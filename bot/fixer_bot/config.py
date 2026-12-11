"""Process-wide settings of the shared fixer bot. Everything per project lives in project_context."""
import contextvars
import json
import os
import re
import tempfile
from typing import Any, Dict, Optional


SLACK_BOT_TOKEN = os.environ.get("SLACK_BOT_TOKEN")
SLACK_APP_TOKEN = os.environ.get("SLACK_APP_TOKEN")
GITHUB_TOKEN = os.environ.get("GITHUB_TOKEN")
GITHUB_PUSH_TOKEN = os.environ.get("GITHUB_PUSH_TOKEN")
GITHUB_API_BASE = os.environ.get("GITHUB_API_BASE", "https://api.github.com")
# Where repositories are cloned from; tests point it at local bare repos.
GITHUB_GIT_BASE = os.environ.get("GITHUB_GIT_BASE", "https://github.com")
REQUIRE_HUMAN_GITHUB_TOKEN = os.environ.get("REQUIRE_HUMAN_GITHUB_TOKEN", "1").strip().lower() not in ("0", "false", "no")

MODEL_EASY = (os.environ.get("MODEL_EASY") or "gpt-5.4-mini").strip()
MODEL_MEDIUM = (os.environ.get("MODEL_MEDIUM") or "gpt-5.4").strip()
MODEL_COMPLEX = (os.environ.get("MODEL_COMPLEX") or "gpt-5.5").strip()

SUPABASE_URL = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()

THREAD_CONTEXT_LIMIT = int(os.environ.get("SLACK_THREAD_CONTEXT_LIMIT", "50"))
DEDUP_WINDOW_SEC = int(os.environ.get("SLACK_THREAD_DEDUP_WINDOW_SEC", "20"))
MAX_CLARIFY_ROUNDS = int(os.environ.get("SLACK_MAX_CLARIFY_ROUNDS", "2"))
ENABLE_IMAGE_VISION = os.environ.get("ENABLE_IMAGE_VISION", "1").strip().lower() not in ("0", "false", "no")
ENABLE_IMAGE_VISION_FOR_FUNCTIONALITY = (
    os.environ.get("ENABLE_IMAGE_VISION_FOR_FUNCTIONALITY", "0").strip().lower() in ("1", "true", "yes")
)
AGENT_TIMEOUT_SEC = int(os.environ.get("OPENAI_AGENT_TIMEOUT_SEC", "900"))
TRIAGE_TIMEOUT_SEC = int(os.environ.get("OPENAI_TRIAGE_TIMEOUT_SEC", "420"))
VALIDATION_TIMEOUT_SEC = int(os.environ.get("VALIDATION_TIMEOUT_SEC", "360"))
SESSION_STORE_PATH = os.environ.get(
    "SLACK_SESSION_STORE_PATH",
    os.path.join(tempfile.gettempdir(), "bug_fixer_sessions.json"),
)
SLACK_FIXER_BOT_USER_ID = (os.environ.get("SLACK_AI_FIXER_BOT_USER_ID") or os.environ.get("SLACK_BOT_USER_ID") or "").strip()

# The reporting developer's OpenAI key, set per fix job by byok.openai_key_scope(). There is no team key.
_OPENAI_KEY: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar("openai_key", default=None)


def openai_api_key() -> str:
    return _OPENAI_KEY.get() or ""


def set_openai_key_override(api_key: Optional[str]) -> contextvars.Token:
    return _OPENAI_KEY.set(api_key)


def reset_openai_key_override(token: contextvars.Token) -> None:
    _OPENAI_KEY.reset(token)


def github_auth_token() -> str:
    return (GITHUB_PUSH_TOKEN or GITHUB_TOKEN or "").strip()


def git_author_name() -> str:
    return (os.environ.get("GIT_AUTHOR_NAME") or "").strip() or "0125 Bug Fixer"


def git_author_email() -> str:
    return (os.environ.get("GIT_AUTHOR_EMAIL") or "").strip() or "bug-fixer@users.noreply.github.com"


def choose_model_from_message(message: str) -> str:
    normalized = re.sub(r"[*_`]", "", message or "")
    explicit = re.search(r"\b(?:ai\s*)?model\s*override\s*:\s*([a-zA-Z0-9._-]+)\b", normalized, re.IGNORECASE)
    if explicit:
        return explicit.group(1).strip()
    payload = parse_bug_fix_payload(message)
    payload_model = str(payload.get("aiModel") or "").strip()
    if payload_model:
        return payload_model
    match = re.search(r"\bai\s*fix\s*:\s*(easy|medium|complex)\b", normalized, re.IGNORECASE)
    if not match:
        return MODEL_EASY
    tier = match.group(1).lower()
    if tier == "complex":
        return MODEL_COMPLEX
    if tier == "medium":
        return MODEL_MEDIUM
    return MODEL_EASY


def choose_image_vision_from_message(message: str) -> Optional[bool]:
    normalized = re.sub(r"[*_`]", "", message or "")
    match = re.search(r"\bai\s*use\s*screenshots\s*:\s*([a-zA-Z]+)\b", normalized, re.IGNORECASE)
    if not match:
        return None
    token = (match.group(1) or "").strip().lower()
    if token in ("yes", "true", "on", "1", "si"):
        return True
    if token in ("no", "false", "off", "0"):
        return False
    return None


def should_auto_fix_from_report(message: str) -> bool:
    text = (message or "").lower()
    return ("ai fix:" in text or "ai assigned:" in text) and "bug" in text


def is_affirmative(text: str) -> bool:
    return bool(
        re.search(r"\b(si|yes|ok|okay|confirmo|procede|adelante|dale|go ahead|hazlo|aplica)\b", (text or "").strip().lower())
    )


def is_negative(text: str) -> bool:
    return bool(re.search(r"\b(no|stop|cancel|cancela|espera|todavia no|aun no)\b", (text or "").strip().lower()))


def is_cancel_request(text: str) -> bool:
    normalized = (text or "").strip().lower()
    return bool(
        re.search(
            r"\b(stop|cancel|cancelar|cancela|abort|aborta|deten|detener|espera|pausa|pause|todavia no|aun no)\b",
            normalized,
        )
    )


def parse_report_sections(message: str) -> Dict[str, str]:
    sections = {"summary": "", "type": "", "steps": "", "expected": "", "actual": "", "environment": ""}
    current = None
    for raw in (message or "").splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.lower().startswith(("severity", "priority", "location")):
            continue
        match = re.match(
            r"^\*{0,2}\s*(summary|type|steps to reproduce|expected|actual|environment)\s*\*{0,2}\s*:?\s*(.*)$",
            line,
            re.IGNORECASE,
        )
        if match:
            key_raw = match.group(1).lower()
            current = "steps" if key_raw.startswith("steps") else key_raw
            sections[current] = (match.group(2) or "").strip()
            continue
        if current:
            sections[current] = (sections[current] + "\n" + line).strip()
    return sections


def parse_bug_fix_payload(message: str) -> Dict[str, Any]:
    match = re.search(r"BUG_FIX_PAYLOAD:\s*(\{.*\})\s*$", message or "", re.MULTILINE | re.DOTALL)
    if not match:
        return {}
    try:
        payload = json.loads(match.group(1))
        return payload if isinstance(payload, dict) else {}
    except Exception:
        return {}


def extract_bug_info(message: str) -> Dict[str, Any]:
    sections = parse_report_sections(message)
    payload = parse_bug_fix_payload(message)
    issue_type = "functionality"
    type_value = (sections.get("type") or payload.get("issueType") or "").lower()
    if "design" in type_value or "ux" in type_value:
        issue_type = "design"
    elif "functionality" in type_value:
        issue_type = "functionality"
    ai_use_screenshots = choose_image_vision_from_message(message)
    if "aiUseScreenshots" in payload:
        ai_use_screenshots = bool(payload.get("aiUseScreenshots"))
    return {
        "title": (sections.get("summary") or payload.get("summary") or "").strip(),
        "issue_type": issue_type,
        "description": message,
        "agent_model": choose_model_from_message(message),
        "project_id": str(payload.get("project") or "").strip(),
        "ai_use_screenshots": ai_use_screenshots,
        "sections": sections,
    }


def extract_report_focus(message: str, sections: Optional[Dict[str, str]] = None) -> str:
    sections = sections or parse_report_sections(message)
    if not any((sections.get("summary"), sections.get("type"), sections.get("steps"), sections.get("expected"), sections.get("actual"), sections.get("environment"))):
        return (message or "").strip()
    lines = []
    if (sections.get("summary") or "").strip():
        lines.append(f"Summary: {sections['summary'].strip()}")
    if (sections.get("type") or "").strip():
        lines.append(f"Type: {sections['type'].strip()}")
    if (sections.get("steps") or "").strip():
        lines.append("Steps to reproduce:")
        lines.extend((sections["steps"] or "").splitlines())
    if (sections.get("expected") or "").strip():
        lines.append("Expected:")
        lines.extend((sections["expected"] or "").splitlines())
    if (sections.get("actual") or "").strip():
        lines.append("Actual:")
        lines.extend((sections["actual"] or "").splitlines())
    if (sections.get("environment") or "").strip():
        lines.append("Environment:")
        lines.extend((sections["environment"] or "").splitlines())
    return "\n".join(lines).strip()
