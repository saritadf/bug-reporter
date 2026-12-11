import base64
import json
import os
import re
import tempfile
from typing import Any, Dict, List, Optional

import requests
from slack_sdk import WebClient

from .config import (
    ENABLE_IMAGE_VISION,
    ENABLE_IMAGE_VISION_FOR_FUNCTIONALITY,
    SLACK_BOT_TOKEN,
    SLACK_FIXER_BOT_USER_ID,
    THREAD_CONTEXT_LIMIT,
    is_affirmative,
    openai_api_key,
    should_auto_fix_from_report,
)


# SLACK_API_BASE lets tests point the client at a local fake Slack.
client = WebClient(token=SLACK_BOT_TOKEN, base_url=os.environ.get("SLACK_API_BASE", "https://slack.com/api/"))


def is_fixer_bot_message(msg: Dict[str, Any]) -> bool:
    return bool(SLACK_FIXER_BOT_USER_ID and (msg.get("user") or "").strip() == SLACK_FIXER_BOT_USER_ID)


def normalize_message_text(msg: Dict[str, Any]) -> str:
    text = (msg.get("text") or "").strip()
    if not text:
        return ""
    ts = msg.get("ts") or ""
    user = msg.get("user") or msg.get("username") or "unknown"
    return f"[{ts}] {user}: {text}"


def fetch_thread_context(channel: str, thread_ts: str) -> Dict[str, Any]:
    if not channel or not thread_ts:
        return {"messages": [], "text": "", "files": []}
    thread_messages = client.conversations_replies(channel=channel, ts=thread_ts, limit=THREAD_CONTEXT_LIMIT)
    messages = thread_messages.get("messages", [])
    collected_text: List[str] = []
    collected_files: List[Dict[str, Any]] = []
    for msg in messages:
        is_root_message = (msg.get("ts") or "") == thread_ts
        if (not is_fixer_bot_message(msg)) or is_root_message:
            normalized = normalize_message_text(msg)
            if normalized:
                collected_text.append(normalized)
        for file_info in msg.get("files", []) or []:
            collected_files.append(file_info)
    return {"messages": messages, "text": "\n".join(collected_text).strip(), "files": collected_files}


def summarize_files(files: List[Dict[str, Any]]) -> str:
    if not files:
        return "None"
    lines = []
    for file_info in files:
        name = file_info.get("name") or file_info.get("id") or "unknown"
        mimetype = file_info.get("mimetype") or "unknown"
        lines.append(f"- {name} ({mimetype})")
    return "\n".join(lines)


def download_slack_file(file_info: Dict[str, Any], target_dir: str) -> Optional[str]:
    url = file_info.get("url_private_download") or file_info.get("url_private")
    if not url:
        return None
    filename = file_info.get("name") or f"slack-file-{file_info.get('id', 'unknown')}"
    safe_name = re.sub(r"[^a-zA-Z0-9._-]", "_", filename)
    local_path = os.path.join(target_dir, safe_name)
    try:
        with requests.get(url, headers={"Authorization": f"Bearer {SLACK_BOT_TOKEN}"}, stream=True, timeout=30) as resp:
            resp.raise_for_status()
            with open(local_path, "wb") as f:
                for chunk in resp.iter_content(chunk_size=8192):
                    if chunk:
                        f.write(chunk)
        return local_path
    except Exception:
        return None


def download_thread_images(files: List[Dict[str, Any]]) -> Dict[str, Any]:
    if not files:
        return {"dir": None, "paths": []}
    temp_dir = tempfile.mkdtemp(prefix="slack-bug-files-")
    paths: List[str] = []
    for file_info in files:
        if not (file_info.get("mimetype") or "").lower().startswith("image/"):
            continue
        local_path = download_slack_file(file_info, temp_dir)
        if local_path:
            paths.append(local_path)
    return {"dir": temp_dir, "paths": paths}


def describe_images_openai_via_base64(image_paths: List[str]) -> str:
    if not image_paths or not openai_api_key():
        return ""
    content: List[Dict[str, Any]] = [{"type": "input_text", "text": "Describe only bug-relevant UI findings from these screenshots in short bullets."}]
    for path in image_paths:
        try:
            with open(path, "rb") as f:
                b64 = base64.b64encode(f.read()).decode("utf-8")
            mime = "image/png" if path.lower().endswith(".png") else "image/jpeg"
            content.append({"type": "input_image", "image_url": f"data:{mime};base64,{b64}"})
        except Exception:
            continue
    payload = {"model": "gpt-4o-mini", "input": [{"role": "user", "content": content}], "temperature": 0.2, "max_output_tokens": 300}
    headers = {"Authorization": f"Bearer {openai_api_key()}", "Content-Type": "application/json"}
    try:
        resp = requests.post(f"{os.environ.get('OPENAI_API_BASE', 'https://api.openai.com/v1').rstrip('/')}/responses", headers=headers, data=json.dumps(payload), timeout=45)
        resp.raise_for_status()
        data = resp.json()
        if data.get("output_text"):
            return str(data["output_text"]).strip()
        texts: List[str] = []
        for item in data.get("output", []) or []:
            for block in item.get("content", []) or []:
                if block.get("type") == "output_text":
                    texts.append((block.get("text") or "").strip())
        return "\n".join([text for text in texts if text]).strip()
    except Exception:
        return ""


def should_use_vision(bug_info: Dict[str, Any], image_paths: List[str]) -> bool:
    if not image_paths:
        return False
    if not (ENABLE_IMAGE_VISION and openai_api_key()):
        return False
    explicit_pref = bug_info.get("ai_use_screenshots")
    if isinstance(explicit_pref, bool):
        return explicit_pref
    issue_type = (bug_info.get("issue_type") or "").strip().lower()
    return issue_type in ("design", "ux") or ENABLE_IMAGE_VISION_FOR_FUNCTIONALITY


def build_clarification_message(questions: List[str]) -> str:
    lines = ["I need a quick clarification before fixing this bug:"]
    for question in questions[:2]:
        lines.append(f"- {question}")
    lines.extend(
        [
            "",
            "Reply with one of these patterns so I do not misread the intent:",
            "- `Only fix the reported element. Use the existing token/theme style.`",
            "- `No other UI elements should change. Use the screenshot/report as reference.`",
            "- `Expected behavior: ...`",
            "",
            "To stop the flow, reply `cancel fix`.",
        ]
    )
    return "\n".join(lines)


def _slack_link(url: Any, label: str) -> str:
    text = str(url or "").strip()
    if not text:
        return "Not available"
    return f"<{text}|{label}>"


def _trim_line(value: Any, limit: int = 260) -> str:
    text = str(value or "").strip()
    if len(text) <= limit:
        return text
    return text[: limit - 3].rstrip() + "..."


def _bullet_section(title: str, items: List[Any], limit: int = 5) -> List[str]:
    clean = [_trim_line(item) for item in items if str(item or "").strip()]
    if not clean:
        return []
    lines = ["", f"*{title}*"]
    lines.extend(f"- {item}" for item in clean[:limit])
    if len(clean) > limit:
        lines.append(f"- ...and {len(clean) - limit} more")
    return lines


def post_working_message(channel: str, thread_ts: str, bug_info: Dict[str, Any], model: str) -> None:
    project_name = (bug_info.get("project_name") or "").strip() or "unknown project"
    existing_pr_number = bug_info.get("existing_pr_number")
    action = f"Updating PR #{existing_pr_number}" if existing_pr_number else "Analyzing bug"
    client.chat_postMessage(
        channel=channel,
        thread_ts=thread_ts,
        text=(
            f"*{action}*\n"
            f"> {_trim_line(bug_info.get('title') or 'Untitled', 400)}\n\n"
            f"*Project:* {project_name}\n"
            f"*Model:* `{model}`\n"
            "*Workflow:* triage -> code fix -> validation -> PR\n\n"
            "_Heads up: the first run after deploy can take a few minutes while dependencies are prepared, "
            "and validation can take a bit too._"
        ),
    )


def post_progress_message(channel: str, thread_ts: str, text: str) -> None:
    client.chat_postMessage(channel=channel, thread_ts=thread_ts, text=text)


def post_success_message(channel: str, thread_ts: str, result: Dict[str, Any]) -> None:
    updated = bool(result.get("updated_existing_pr"))
    lines = [
        "*Fix completed*",
        "",
        "*Pull request*",
        f"- {_slack_link(result.get('pr_url'), 'Open PR')}",
        f"- Branch: `{result.get('branch')}`",
        f"- Model: `{result.get('model')}`",
        f"- Mode: {'updated existing PR' if updated else 'new PR'}",
    ]
    summary = (result.get("summary") or "").strip()
    if summary:
        lines.extend(["", "*Summary*", f"> {_trim_line(summary, 700)}"])
    changed_files = result.get("changed_files") or []
    if changed_files:
        lines.extend(["", "*Changed files*"])
        lines.extend(f"- `{path}`" for path in changed_files[:8])
        if len(changed_files) > 8:
            lines.append(f"- ...and {len(changed_files) - 8} more")
    evidence_lines = result.get("evidence_lines") or []
    lines.extend(_bullet_section("Investigation evidence", evidence_lines, limit=4))
    validation_lines = result.get("validation_lines") or []
    agent_validation_lines = result.get("agent_validation_lines") or []
    if validation_lines or agent_validation_lines:
        lines.extend(["", "*Validation*"])
        for item in agent_validation_lines[:4]:
            lines.append(f"- Agent: {_trim_line(item)}")
        for item in validation_lines[:4]:
            lines.append(f"- Bot: `{_trim_line(item, 220)}`")
    lines.extend(["", "_Please review the PR before merging._"])
    client.chat_postMessage(channel=channel, thread_ts=thread_ts, text="\n".join(lines))


def post_error_message(channel: str, thread_ts: str, error_text: str) -> None:
    client.chat_postMessage(channel=channel, thread_ts=thread_ts, text=f"*Error while fixing the bug*\n\n```{error_text}```")


def thread_root_text(channel: str, thread_ts: str, fallback_text: str) -> str:
    if not channel or not thread_ts:
        return fallback_text
    replies = client.conversations_replies(channel=channel, ts=thread_ts, limit=THREAD_CONTEXT_LIMIT)
    root = (replies.get("messages") or [{}])[0]
    return (root.get("text") or fallback_text or "").strip()


def can_start_from_message(text: str, channel: str, thread_ts: str) -> bool:
    low_text = (text or "").lower()
    if any(keyword in low_text for keyword in ["fix it", "arregla", "arreglalo", "please fix"]):
        return True
    if should_auto_fix_from_report(text):
        return True
    if is_affirmative(text):
        return should_auto_fix_from_report(thread_root_text(channel, thread_ts, text))
    return False
