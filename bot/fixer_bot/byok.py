"""Fix authorization: which project, and whose OpenAI key, a report may use.

Mirrors service/lib/secrets.ts (same master secret, HKDF parameters, AES-256-GCM layout and grant
format). Change both sides together; bot/tests/test_byok.py pins the contract with vectors produced
by the service code.

A report sent from the widget with an AI model carries `aiKeyGrant` in its BUG_FIX_PAYLOAD line: an
HMAC-signed, channel-bound, expiring token naming the project and the developer. The bot trusts
nothing else in the message for these two facts.
"""
import base64
import hashlib
import hmac
import os
import time
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any, Dict, Iterator, Optional

import requests
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .config import SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL, parse_bug_fix_payload, reset_openai_key_override, set_openai_key_override
from .project_context import ProjectContext

MASTER_SECRET_ENV = "BUG_REPORTER_SECRET"
MIN_MASTER_SECRET_BYTES = 32
HKDF_SALT = b"bug-reporter-0125"
KEY_ENCRYPTION_INFO = b"bug-reporter/ai-key-encryption/v2"
FIX_GRANT_INFO = b"bug-reporter/fix-grant/v2"
GRANT_VERSION = "v2"


class ByokError(RuntimeError):
    """The fix cannot run; the message is safe to post in Slack."""


@dataclass(frozen=True)
class FixGrant:
    project_id: str
    developer_id: str
    report_id: str
    channel_id: str
    expires_at_ms: int


@dataclass(frozen=True)
class JobAuthorization:
    project: ProjectContext
    api_key: str
    developer_id: str

    @property
    def key_last4(self) -> str:
        return self.api_key[-4:]


def _master_secret() -> bytes:
    raw = (os.environ.get(MASTER_SECRET_ENV) or "").strip()
    if not raw:
        raise ByokError(f"{MASTER_SECRET_ENV} is not configured on the fixer bot.")
    try:
        secret = base64.b64decode(raw, validate=True)
    except ValueError as error:
        raise ByokError(f"{MASTER_SECRET_ENV} is not valid base64.") from error
    if len(secret) < MIN_MASTER_SECRET_BYTES:
        raise ByokError(f"{MASTER_SECRET_ENV} must decode to at least {MIN_MASTER_SECRET_BYTES} bytes.")
    return secret


def is_configured() -> bool:
    try:
        _master_secret()
        return bool(SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)
    except ByokError:
        return False


def _derive_key(info: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=HKDF_SALT, info=info).derive(_master_secret())


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def verify_fix_grant(token: str, channel_id: str, now_ms: Optional[int] = None) -> Optional[FixGrant]:
    parts = (token or "").split(".")
    if len(parts) != 7 or parts[0] != GRANT_VERSION:
        return None
    _, project_id, developer_id, report_id, grant_channel_id, expires_raw, signature = parts
    if not expires_raw.isdigit():
        return None
    signing_input = "|".join([GRANT_VERSION, project_id, developer_id, report_id, grant_channel_id, expires_raw]).encode("utf-8")
    expected = _b64url(hmac.new(_derive_key(FIX_GRANT_INFO), signing_input, hashlib.sha256).digest())
    if not hmac.compare_digest(expected, signature):
        return None
    if grant_channel_id != channel_id:
        return None
    expires_at_ms = int(expires_raw)
    if expires_at_ms <= (now_ms if now_ms is not None else int(time.time() * 1000)):
        return None
    return FixGrant(project_id, developer_id, report_id, grant_channel_id, expires_at_ms)


def decrypt_ai_key(ciphertext: str, iv: str, auth_tag: str, developer_id: str) -> str:
    sealed = base64.b64decode(ciphertext) + base64.b64decode(auth_tag)
    return AESGCM(_derive_key(KEY_ENCRYPTION_INFO)).decrypt(base64.b64decode(iv), sealed, developer_id.encode("utf-8")).decode("utf-8")


def _rpc(name: str, args: Dict[str, Any]) -> Any:
    if not (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY):
        raise ByokError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required on the fixer bot.")
    response = requests.post(
        f"{SUPABASE_URL}/rest/v1/rpc/{name}",
        json=args,
        headers={"apikey": SUPABASE_SERVICE_ROLE_KEY, "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}"},
        timeout=15,
    )
    if response.status_code >= 400:
        raise ByokError(f"The bug reporter service database refused {name} (HTTP {response.status_code}).")
    return response.json() if response.content else None


def authorize_job(report_text: str, channel_id: str) -> JobAuthorization:
    """Project + developer key for the report at the root of a thread, or ByokError."""
    grant_token = str(parse_bug_fix_payload(report_text).get("aiKeyGrant") or "").strip()
    if not grant_token:
        raise ByokError(
            "This report has no AI fix authorization. Send it from the app's bug reporter with an AI model selected."
        )
    grant = verify_fix_grant(grant_token, channel_id)
    if not grant:
        raise ByokError("The AI fix authorization of this report is invalid or expired. Send the report again from the app.")

    project_data = _rpc("bug_reporter_get_project", {"p_project_id": grant.project_id})
    if not project_data:
        raise ByokError(f"Project {grant.project_id!r} is not registered in the bug reporter service.")
    try:
        project = ProjectContext.from_service(project_data)
    except ValueError as error:
        raise ByokError(str(error)) from error

    key = _rpc("bug_reporter_get_ai_key", {"p_developer_id": grant.developer_id})
    if not key:
        raise ByokError("The reporter has no OpenAI key stored any more. Add it again in the app and resend the report.")
    try:
        api_key = decrypt_ai_key(key["ciphertext"], key["iv"], key["authTag"], grant.developer_id)
    except Exception as error:
        raise ByokError("The stored OpenAI key could not be decrypted. The reporter should save it again.") from error
    return JobAuthorization(project=project, api_key=api_key, developer_id=grant.developer_id)


@contextmanager
def openai_key_scope(api_key: str) -> Iterator[None]:
    """Every OpenAI call in this job uses `api_key` until the block exits."""
    token = set_openai_key_override(api_key)
    try:
        yield
    finally:
        reset_openai_key_override(token)
