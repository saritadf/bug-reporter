"""Test environment: every external service (Supabase RPC, OpenAI, GitHub API, git remote) is local.

Settings are read at import time, so the environment is fixed here before any fixer_bot import.
"""
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import pytest

BOT_ROOT = Path(__file__).resolve().parents[1]
CONTRACT = json.loads((BOT_ROOT.parent / "contract" / "crypto-vectors.json").read_text(encoding="utf-8"))
WORK_DIR = Path(tempfile.mkdtemp(prefix="bug-fixer-tests-"))

Handler = Callable[[str, str, Dict[str, str], Any], Tuple[int, Any]]


class FakeServices:
    """One HTTP server standing in for Supabase, OpenAI and GitHub; tests swap the handler."""

    def __init__(self) -> None:
        self.requests: List[Dict[str, Any]] = []
        self.handler: Optional[Handler] = None
        services = self

        class _RequestHandler(BaseHTTPRequestHandler):
            def _serve(self) -> None:
                length = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(length) if length else b""
                body = json.loads(raw) if raw else None
                headers = {key.lower(): value for key, value in self.headers.items()}
                services.requests.append({"method": self.command, "path": self.path, "headers": headers, "body": body})
                status, payload = services.handler(self.command, self.path, headers, body) if services.handler else (404, {})
                data = json.dumps(payload).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_GET = do_POST = _serve

            def log_message(self, *_: Any) -> None:
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), _RequestHandler)
        self.base_url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def calls(self, prefix: str) -> List[Dict[str, Any]]:
        return [request for request in self.requests if request["path"].startswith(prefix)]


SERVICES = FakeServices()

os.environ.update(
    {
        "BUG_REPORTER_SECRET": CONTRACT["masterSecret"],
        "SUPABASE_URL": SERVICES.base_url,
        "SUPABASE_SERVICE_ROLE_KEY": "service-role-test",
        "OPENAI_API_BASE": f"{SERVICES.base_url}/v1",
        "GITHUB_API_BASE": f"{SERVICES.base_url}/github",
        "GITHUB_GIT_BASE": str(WORK_DIR / "remotes"),
        "GITHUB_TOKEN": "ghp_test",
        "BOT_REPOS_ROOT": str(WORK_DIR / "checkouts"),
        "SLACK_BOT_TOKEN": "xoxb-test",
        "SLACK_SESSION_STORE_PATH": str(WORK_DIR / "sessions.json"),
        "GIT_AUTHOR_NAME": "Bug Fixer Test",
        "GIT_AUTHOR_EMAIL": "bug-fixer-test@example.com",
        "GIT_COMMITTER_NAME": "Bug Fixer Test",
        "GIT_COMMITTER_EMAIL": "bug-fixer-test@example.com",
    }
)
sys.path.insert(0, str(BOT_ROOT))


@pytest.fixture
def services() -> FakeServices:
    SERVICES.requests.clear()
    SERVICES.handler = None
    yield SERVICES
    SERVICES.handler = None
