import json

import pytest

from conftest import CONTRACT
from fixer_bot import byok

GRANT = CONTRACT["grant"]
CLAIMS = GRANT["claims"]
PROJECT_ROW = {
    "id": "gramo",
    "name": "Gramo",
    "githubRepo": "acme/widget",
    "baseBranch": "main",
    "writablePaths": ["src/"],
    "installCommand": None,
    "verifyCommand": None,
}


def report_with_grant(token: str) -> str:
    return "*Bug report*\n*Summary:* Greeting typo\nBUG_FIX_PAYLOAD: " + json.dumps({"project": "gramo", "aiKeyGrant": token})


def supabase(project=PROJECT_ROW, key=None):
    stored = key if key is not None else CONTRACT["encryptedAiKey"]

    def handle(method, path, headers, body):
        assert headers["authorization"] == "Bearer service-role-test"
        if path == "/rest/v1/rpc/bug_reporter_get_project":
            return 200, project if body == {"p_project_id": CLAIMS["projectId"]} else None
        if path == "/rest/v1/rpc/bug_reporter_get_ai_key":
            return 200, stored if body == {"p_developer_id": CLAIMS["developerId"]} else None
        return 404, {}

    return handle


class TestContract:
    def test_decrypts_the_key_the_service_encrypted(self):
        encrypted = CONTRACT["encryptedAiKey"]
        assert byok.decrypt_ai_key(encrypted["ciphertext"], encrypted["iv"], encrypted["authTag"], CONTRACT["developerId"]) == CONTRACT["aiKey"]

    def test_key_is_bound_to_its_developer(self):
        encrypted = CONTRACT["encryptedAiKey"]
        with pytest.raises(Exception):
            byok.decrypt_ai_key(encrypted["ciphertext"], encrypted["iv"], encrypted["authTag"], "another-developer")

    def test_verifies_the_grant_the_service_signed(self):
        grant = byok.verify_fix_grant(GRANT["token"], CLAIMS["channelId"], now_ms=0)
        assert grant == byok.FixGrant(CLAIMS["projectId"], CLAIMS["developerId"], CLAIMS["reportId"], CLAIMS["channelId"], CLAIMS["expiresAtMs"])


class TestGrantRejection:
    def test_other_channel(self):
        assert byok.verify_fix_grant(GRANT["token"], "C0OTHERCHAN", now_ms=0) is None

    def test_expired(self):
        assert byok.verify_fix_grant(GRANT["token"], CLAIMS["channelId"], now_ms=CLAIMS["expiresAtMs"]) is None

    @pytest.mark.parametrize("index,value", [(1, "lista-de-casa"), (2, "00000000-0000-0000-0000-000000000000"), (5, "4102444800001")])
    def test_tampered_claim(self, index, value):
        parts = GRANT["token"].split(".")
        parts[index] = value
        assert byok.verify_fix_grant(".".join(parts), CLAIMS["channelId"], now_ms=0) is None

    @pytest.mark.parametrize("token", ["", "v1.a.b.c.d", "v2.gramo.x.r.C.notanumber.sig", GRANT["token"] + "x"])
    def test_malformed(self, token):
        assert byok.verify_fix_grant(token, CLAIMS["channelId"], now_ms=0) is None


class TestAuthorizeJob:
    def test_resolves_project_and_reporter_key(self, services):
        services.handler = supabase()
        authorization = byok.authorize_job(report_with_grant(GRANT["token"]), CLAIMS["channelId"])
        assert authorization.project.github_repo == "acme/widget"
        assert authorization.project.writable_paths == ("src/",)
        assert authorization.api_key == CONTRACT["aiKey"]
        assert authorization.key_last4 == "wxyz"

    def test_report_without_grant_never_uses_a_server_key(self, services):
        services.handler = supabase()
        with pytest.raises(byok.ByokError, match="no AI fix authorization"):
            byok.authorize_job("*Summary:* hi\nBUG_FIX_PAYLOAD: {\"project\": \"gramo\"}", CLAIMS["channelId"])
        assert services.requests == []

    def test_grant_copied_to_another_channel_is_refused(self, services):
        services.handler = supabase()
        with pytest.raises(byok.ByokError, match="invalid or expired"):
            byok.authorize_job(report_with_grant(GRANT["token"]), "C0OTHERCHAN")
        assert services.requests == []

    def test_unregistered_project(self, services):
        services.handler = supabase(project=None)
        with pytest.raises(byok.ByokError, match="not registered"):
            byok.authorize_job(report_with_grant(GRANT["token"]), CLAIMS["channelId"])

    def test_key_removed_after_reporting(self, services):
        services.handler = supabase(key={})
        with pytest.raises(byok.ByokError, match="no OpenAI key stored"):
            byok.authorize_job(report_with_grant(GRANT["token"]), CLAIMS["channelId"])

    def test_scope_sets_and_restores_the_key(self):
        from fixer_bot.config import openai_api_key

        assert openai_api_key() == ""
        with byok.openai_key_scope("sk-scoped"):
            assert openai_api_key() == "sk-scoped"
        assert openai_api_key() == ""
