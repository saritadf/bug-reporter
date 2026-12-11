"""Shared Slack fixer bot: turns bug reports from any registered project into pull requests.

Flow per thread: report (with signed grant) -> authorize (project + developer key) -> triage ->
fix -> project verification -> AI review -> PR. Clarifying questions and "update this PR" follow-ups
reuse the thread root's grant, so they always run for the same project and key.
"""
import logging
import os
import threading
import time
from threading import Thread
from typing import Any, Dict, List, Optional

from flask import Flask
from slack_sdk.socket_mode import SocketModeClient
from slack_sdk.socket_mode.request import SocketModeRequest
from slack_sdk.socket_mode.response import SocketModeResponse

from .agent_runner import run_agentic_fix
from .byok import ByokError, authorize_job, is_configured, openai_key_scope
from .config import (
    DEDUP_WINDOW_SEC,
    MAX_CLARIFY_ROUNDS,
    MODEL_COMPLEX,
    MODEL_EASY,
    MODEL_MEDIUM,
    REQUIRE_HUMAN_GITHUB_TOKEN,
    SESSION_STORE_PATH,
    SLACK_APP_TOKEN,
    SLACK_BOT_TOKEN,
    SLACK_FIXER_BOT_USER_ID,
    extract_bug_info,
    git_author_email,
    git_author_name,
    github_auth_token,
    is_cancel_request,
)
from .github_ops import configure_git_identity, log_github_token_identity
from .project_context import project_scope
from .sessions import SessionStore
from .slack_ops import (
    build_clarification_message,
    can_start_from_message,
    client,
    post_error_message,
    post_progress_message,
    post_success_message,
    post_working_message,
    thread_root_text,
)

logging.getLogger("werkzeug").setLevel(logging.ERROR)

app = Flask(__name__)
session_store = SessionStore(SESSION_STORE_PATH)
last_event_processed: Dict[str, float] = {}
IGNORED_SUBTYPES = {"message_changed", "message_deleted", "channel_join", "channel_leave", "channel_topic"}

# One checkout per repository: jobs for the same repo run one at a time.
_repo_locks: Dict[str, threading.Lock] = {}
_repo_locks_guard = threading.Lock()


def _repo_lock(github_repo: str) -> threading.Lock:
    with _repo_locks_guard:
        return _repo_locks.setdefault(github_repo, threading.Lock())


def build_combined_report(base_message: str, notes: List[str]) -> str:
    clean_notes = [note.strip() for note in (notes or []) if (note or "").strip()]
    if not clean_notes:
        return (base_message or "").strip()
    bullets = "\n".join(f"- {note}" for note in clean_notes)
    return f"{(base_message or '').strip()}\n\nAdditional thread details:\n{bullets}".strip()


def build_bug_info_for_thread(report_text: str, channel: str, thread_ts: str, fallback_model: str = MODEL_EASY) -> tuple[Dict[str, Any], str]:
    bug_info = extract_bug_info(report_text)
    bug_info["channel"] = channel
    bug_info["thread_ts"] = thread_ts
    return bug_info, bug_info.get("agent_model") or fallback_model


def set_session(thread_ts: str, state: str, **fields: Any) -> None:
    session_store.set(thread_ts, {"state": state, "updated_at": int(time.time()), **fields})


def result_error_text(result: Dict[str, Any]) -> str:
    error_text = result.get("error") or "Unknown error"
    validation_lines = result.get("validation_lines") or []
    if validation_lines:
        error_text += "\n\n" + "\n".join(validation_lines[:6])
    return error_text


def resolve_fix_result(channel: str, thread_ts: str, result: Dict[str, Any], base_message: str, notes: List[str], clarify_rounds: int, model: str) -> None:
    if result.get("needs_clarification"):
        next_round = clarify_rounds + 1
        if next_round > MAX_CLARIFY_ROUNDS:
            session_store.clear(thread_ts)
            post_error_message(channel, thread_ts, "The agent still needs clarification after the configured limit.")
            return
        set_session(thread_ts, "clarifying", base_message=base_message, notes=notes, clarify_rounds=next_round, model=model)
        client.chat_postMessage(channel=channel, thread_ts=thread_ts, text=build_clarification_message(result.get("questions") or []))
        return
    if result.get("success"):
        set_session(thread_ts, "done", pr_url=result.get("pr_url"), branch=result.get("branch"), model=result.get("model"))
        post_success_message(channel, thread_ts, result)
        return
    session_store.clear(thread_ts)
    post_error_message(channel, thread_ts, result_error_text(result))


def run_fix_job(
    channel: str,
    thread_ts: str,
    bug_info: Dict[str, Any],
    report_text: str,
    model: str,
    base_message: str,
    notes: List[str],
    clarify_rounds: int,
) -> None:
    try:
        # The thread root (base_message) carries the signed grant; follow-up messages never can.
        authorization = authorize_job(base_message, channel)
        bug_info["project_name"] = authorization.project.name
        post_working_message(channel, thread_ts, bug_info, model)
        post_progress_message(channel, thread_ts, f"Using the reporter's own OpenAI key (····{authorization.key_last4}).")
        lock = _repo_lock(authorization.project.github_repo)
        if lock.locked():
            post_progress_message(channel, thread_ts, "Another fix for this repository is running; this one starts right after it.")
        with lock, project_scope(authorization.project), openai_key_scope(authorization.api_key):
            result = run_agentic_fix(bug_info, report_text, model, progress_callback=lambda text: post_progress_message(channel, thread_ts, text))
        resolve_fix_result(channel, thread_ts, result, base_message, notes, clarify_rounds, model)
    except ByokError as error:
        session_store.clear(thread_ts)
        post_error_message(channel, thread_ts, str(error))
    except Exception as error:
        session_store.clear(thread_ts)
        client.chat_postMessage(channel=channel, thread_ts=thread_ts, text=f"*Unexpected error*\n\n```{error}```")


def start_job(channel: str, thread_ts: str, bug_info: Dict[str, Any], report_text: str, model: str, base_message: str, notes: List[str], rounds: int) -> None:
    set_session(thread_ts, "fixing", base_message=base_message, notes=notes, clarify_rounds=rounds, model=model)
    Thread(target=run_fix_job, args=(channel, thread_ts, bug_info, report_text, model, base_message, notes, rounds), daemon=True).start()


def is_existing_pr_update_request(text: str) -> bool:
    normalized = (text or "").lower()
    if not normalized or any(phrase in normalized for phrase in ["new pr", "nueva pr", "new pull request", "nueva pull request"]):
        return False
    return any(
        phrase in normalized
        for phrase in [
            "update this pr", "update the pr", "update pr", "same pr", "same pull request", "misma pr",
            "actualiza pr", "actualiza esta pr", "actualiza la pr", "corrige esta pr", "corrige la pr",
            "fix this pr", "fix the pr", "fix pr", "fix your pr", "fix your previous change",
            "fix the previous change", "corrige tu fix", "corrige el fix", "arregla tu fix", "arregla el fix",
        ]
    )


def _pr_number_from_session(session: Optional[Dict[str, Any]]) -> Optional[int]:
    url = str((session or {}).get("pr_url") or "")
    tail = url.rstrip("/").rsplit("/", 1)[-1]
    return int(tail) if tail.isdigit() else None


def handle_message(event: Dict[str, Any], is_mention: bool = False) -> None:
    text = event.get("text", "")
    channel = event.get("channel")
    event_ts = event.get("ts") or ""
    thread_ts = event.get("thread_ts") or event_ts
    session = session_store.get(thread_ts)
    now = time.time()
    event_key = f"{channel}:{event_ts}:{event.get('subtype') or ''}"
    last_seen = last_event_processed.get(event_key)
    if last_seen and (now - last_seen) < DEDUP_WINDOW_SEC:
        return
    last_event_processed[event_key] = now
    state = (session or {}).get("state") or ""

    if state == "clarifying":
        if is_cancel_request(text):
            session_store.clear(thread_ts)
            client.chat_postMessage(channel=channel, thread_ts=thread_ts, text="Cancelled. Mention me in this thread to restart.")
            return
        notes = [*(session.get("notes") or []), text.strip()] if text.strip() else list(session.get("notes") or [])
        base_message = session.get("base_message") or ""
        combined = build_combined_report(base_message, notes)
        bug_info, model = build_bug_info_for_thread(combined, channel, thread_ts, session.get("model") or MODEL_EASY)
        bug_info.update(skip_triage=True, clarification_answer=text)
        start_job(channel, thread_ts, bug_info, combined, model, base_message, notes, int(session.get("clarify_rounds") or 0))
        return
    if state == "fixing":
        print("Ignoring message while a job is already running for this thread")
        return

    if is_existing_pr_update_request(text):
        pr_number = _pr_number_from_session(session)
        if not pr_number:
            client.chat_postMessage(channel=channel, thread_ts=thread_ts, text="I can only update a PR I opened in this thread.")
            return
        root = thread_root_text(channel, thread_ts, text)
        combined = f"{root.strip()}\n\nFollow-up instruction for existing PR #{pr_number}:\n{text.strip()}"
        bug_info, model = build_bug_info_for_thread(combined, channel, thread_ts, str((session or {}).get("model") or MODEL_EASY))
        bug_info.update(existing_pr_number=pr_number, skip_triage=True)
        start_job(channel, thread_ts, bug_info, combined, model, root, [text], 0)
        return

    if not is_mention and not can_start_from_message(text, channel, thread_ts):
        return
    root = thread_root_text(channel, thread_ts, text) or text
    bug_info, model = build_bug_info_for_thread(root, channel, thread_ts)
    start_job(channel, thread_ts, bug_info, root, model, root, [], 0)


def process_socket_mode_request(socket_client: SocketModeClient, req: SocketModeRequest) -> None:
    if req.type != "events_api":
        return
    socket_client.send_socket_mode_response(SocketModeResponse(envelope_id=req.envelope_id))
    event = req.payload.get("event", {})
    event_type = event.get("type")
    text = event.get("text") or ""
    mentions_fixer = bool(SLACK_FIXER_BOT_USER_ID and f"<@{SLACK_FIXER_BOT_USER_ID}>" in text)
    if event.get("bot_id") and not mentions_fixer:
        return
    if event_type == "app_mention":
        handle_message(event, is_mention=True)
    elif event_type == "message" and event.get("subtype") not in IGNORED_SUBTYPES:
        handle_message(event, is_mention=mentions_fixer)


@app.route("/")
def home():
    return {"status": "running", "service": "bug-fixer"}, 200


@app.route("/health")
def health():
    return {"status": "healthy", "configured": is_configured()}, 200


def main() -> None:
    if not all([SLACK_BOT_TOKEN, SLACK_APP_TOKEN]):
        raise ValueError("SLACK_BOT_TOKEN and SLACK_APP_TOKEN are required")
    if not is_configured():
        raise ValueError("BUG_REPORTER_SECRET, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required")
    if not github_auth_token():
        raise ValueError("GITHUB_TOKEN (or GITHUB_PUSH_TOKEN) with access to every project repo is required")
    configure_git_identity()
    gh_info = log_github_token_identity()
    if REQUIRE_HUMAN_GITHUB_TOKEN and (
        (gh_info.get("token_type") or "") in {"github_app_installation_token", "github_app_user_token"}
        or (gh_info.get("account_type") or "").lower() == "bot"
    ):
        raise ValueError("Use a human user's GitHub PAT so Vercel attributes the PR deploys (set REQUIRE_HUMAN_GITHUB_TOKEN=0 to skip).")
    print(f"Git author: {git_author_name()} <{git_author_email()}>")
    print(f"Models: easy={MODEL_EASY} medium={MODEL_MEDIUM} complex={MODEL_COMPLEX}")
    port = int(os.environ.get("PORT", 10000))
    Thread(target=lambda: app.run(host="0.0.0.0", port=port, debug=False, use_reloader=False), daemon=True, name="health").start()
    print("Connecting to Slack Socket Mode...")
    socket_client = SocketModeClient(app_token=SLACK_APP_TOKEN, web_client=client)
    socket_client.socket_mode_request_listeners.append(process_socket_mode_request)
    socket_client.connect()
    print("Bug fixer connected.")
    threading.Event().wait()
