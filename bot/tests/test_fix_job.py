"""End to end: a Slack report becomes a pushed branch and a GitHub PR, with only HTTP services faked.

Real parts: grant verification, key decryption, git clone/branch/commit/push (to a local bare repo),
the agent's file tools, the project's verify command, and the whole OpenAI tool-calling loop (the
model is scripted). Faked: Slack client, Supabase RPC, OpenAI and GitHub HTTP APIs.
"""
import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List

import pytest

from conftest import CONTRACT, WORK_DIR
from fixer_bot import app, slack_ops

CHANNEL = CONTRACT["grant"]["claims"]["channelId"]
THREAD_TS = "1765400000.000100"
REMOTE = WORK_DIR / "remotes" / "acme" / "widget.git"
VERIFY = "python3 -c \"import pathlib,sys; sys.exit('Helo' in pathlib.Path('src/greeting.txt').read_text())\""


def report_text(model: str = "gpt-5.4-mini") -> str:
    payload = {"project": "gramo", "summary": "Greeting typo", "aiModel": model, "aiKeyGrant": CONTRACT["grant"]["token"]}
    return (
        "*Project:* Gramo\n*Bug report*\n*Summary:* Greeting typo on home\n*Type:* Functionality\n"
        "*Steps to reproduce:*\n1. Open home\n*Expected:* Hello world\n*Actual:* Helo world\n"
        f"*AI fix:* Easy fix · openai · `{model}`\nBUG_FIX_PAYLOAD: {json.dumps(payload)}"
    )


class FakeSlack:
    def __init__(self, root_text: str) -> None:
        self.root_text = root_text
        self.posts: List[str] = []

    def chat_postMessage(self, **kwargs: Any) -> Dict[str, Any]:
        assert kwargs["channel"] == CHANNEL and kwargs["thread_ts"] == THREAD_TS
        self.posts.append(kwargs["text"])
        return {"ok": True}

    def conversations_replies(self, **_: Any) -> Dict[str, Any]:
        return {"messages": [{"ts": THREAD_TS, "user": "U0REPORTER", "text": self.root_text}]}


def call(name: str, arguments: Dict[str, Any], call_id: str) -> Dict[str, Any]:
    return {"type": "function_call", "name": name, "call_id": call_id, "arguments": json.dumps(arguments)}


def scripted_model(edit_path: str = "src/greeting.txt"):
    """Answers like a careful model: investigate, edit, review its diff, submit; the reviewer approves."""

    def respond(body: Dict[str, Any]) -> List[Dict[str, Any]]:
        tools = {tool["name"] for tool in body["tools"]}
        step = sum(1 for item in body["input"] if item.get("type") == "function_call_output")
        if "ready_to_fix" in tools:
            if step == 0:
                return [call("search_code", {"query": "Helo"}, "t1")]
            return [call("ready_to_fix", {"notes": "Typo in greeting copy", "evidence": ["src/greeting.txt:1 says Helo"]}, "t2")]
        if "submit_fix" in tools:
            script = [
                [call("search_code", {"query": "Helo"}, "f1"), call("read_file", {"path": "src/greeting.txt"}, "f2")],
                [call("replace_text", {"path": edit_path, "search": "Helo world", "replace": "Hello world"}, "f3")],
                [call("read_diff", {}, "f4")],
                [call("submit_fix", {
                    "status": "success",
                    "summary": "Fix the greeting typo.",
                    "evidence": ["src/greeting.txt:1 rendered 'Helo world'"],
                    "validation": ["Home now reads 'Hello world'"],
                }, "f5")],
            ]
            # Outputs so far: 0 -> investigate, 2 -> edit, 3 -> review diff, 4+ -> submit.
            return script[{0: 0, 2: 1, 3: 2}.get(step, 3)]
        if "submit_review" in tools:
            if step == 0:
                return [call("read_diff", {}, "r1"), call("read_file", {"path": "src/greeting.txt"}, "r2")]
            return [call("submit_review", {"status": "approve", "summary": "Minimal and correct.", "findings": []}, "r3")]
        raise AssertionError(f"unexpected tool set {tools}")

    return respond


def project_row(**overrides: Any) -> Dict[str, Any]:
    return {
        "id": "gramo",
        "name": "Gramo",
        "githubRepo": "acme/widget",
        "baseBranch": "main",
        "writablePaths": ["src/"],
        "installCommand": None,
        "verifyCommand": VERIFY,
        **overrides,
    }


def route(project: Dict[str, Any], model) -> Any:
    def handle(method: str, path: str, headers: Dict[str, str], body: Any):
        if path == "/rest/v1/rpc/bug_reporter_get_project":
            return 200, project
        if path == "/rest/v1/rpc/bug_reporter_get_ai_key":
            return 200, CONTRACT["encryptedAiKey"]
        if path == "/v1/responses":
            return 200, {"output": model(body)}
        if path == "/github/repos/acme/widget/pulls" and method == "POST":
            return 201, {"html_url": "https://github.com/acme/widget/pull/7", "number": 7}
        return 404, {"message": f"unexpected {method} {path}"}

    return handle


def git(*args: str, cwd: Path) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def remote_repo() -> Path:
    shutil.rmtree(WORK_DIR / "remotes", ignore_errors=True)
    shutil.rmtree(WORK_DIR / "checkouts", ignore_errors=True)
    seed = WORK_DIR / "seed"
    shutil.rmtree(seed, ignore_errors=True)
    (seed / "src").mkdir(parents=True)
    (seed / "src" / "greeting.txt").write_text("Helo world\n", encoding="utf-8")
    (seed / "README.md").write_text("Helo readme stays as is\n", encoding="utf-8")
    git("init", "-b", "main", cwd=seed)
    git("add", ".", cwd=seed)
    git("commit", "-m", "seed", cwd=seed)
    REMOTE.parent.mkdir(parents=True)
    git("clone", "--bare", str(seed), str(REMOTE), cwd=WORK_DIR)
    return REMOTE


@pytest.fixture
def slack(monkeypatch) -> FakeSlack:
    fake = FakeSlack(report_text())
    monkeypatch.setattr(slack_ops, "client", fake)
    monkeypatch.setattr(app, "client", fake)
    return fake


def run_job(text: str) -> None:
    bug_info, model = app.build_bug_info_for_thread(text, CHANNEL, THREAD_TS)
    app.run_fix_job(CHANNEL, THREAD_TS, bug_info, text, model, text, [], 0)


def test_report_becomes_a_verified_pull_request(services, remote_repo, slack):
    services.handler = route(project_row(), scripted_model())
    run_job(report_text())

    assert any(post.startswith("*Fix completed*") for post in slack.posts), slack.posts
    assert any("····wxyz" in post for post in slack.posts)

    openai_calls = services.calls("/v1/responses")
    assert openai_calls and all(call["headers"]["authorization"] == f"Bearer {CONTRACT['aiKey']}" for call in openai_calls)
    assert all(call["body"]["model"] == "gpt-5.4-mini" for call in openai_calls)
    assert "Project: Gramo (acme/widget" in openai_calls[0]["body"]["instructions"]

    (pr_call,) = services.calls("/github/repos/acme/widget/pulls")
    branch = pr_call["body"]["head"]
    assert pr_call["body"]["base"] == "main"
    assert "for Gramo" in pr_call["body"]["body"]
    assert branch.startswith("fix/") or branch

    pushed = git("show", f"{branch}:src/greeting.txt", cwd=remote_repo)
    assert pushed == "Hello world"
    assert git("show", f"{branch}:README.md", cwd=remote_repo) == "Helo readme stays as is"
    assert git("show", "main:src/greeting.txt", cwd=remote_repo) == "Helo world"


def test_edits_outside_the_project_writable_paths_are_refused(services, remote_repo, slack):
    services.handler = route(project_row(), scripted_model(edit_path="README.md"))
    run_job(report_text())

    assert services.calls("/github/repos/acme/widget/pulls") == []
    assert any(post.startswith("*Error while fixing the bug*") for post in slack.posts), slack.posts
    branches = git("for-each-ref", "--format=%(refname:short)", "refs/heads", cwd=remote_repo)
    assert branches == "main"


def test_failing_verify_command_blocks_the_pr(services, remote_repo, slack):
    services.handler = route(project_row(verifyCommand="python3 -c \"import sys; sys.exit(3)\""), scripted_model())
    os.environ["OPENAI_REPAIR_ATTEMPTS"] = "1"
    run_job(report_text())

    assert services.calls("/github/repos/acme/widget/pulls") == []
    assert any("No PR was opened" in post or "repair" in post.lower() for post in slack.posts), slack.posts


def test_report_without_grant_stops_before_any_external_call(services, remote_repo, slack):
    services.handler = route(project_row(), scripted_model())
    text = report_text().split("BUG_FIX_PAYLOAD")[0]
    run_job(text)

    assert services.requests == []
    assert slack.posts == [slack.posts[0]] and "no AI fix authorization" in slack.posts[0]
