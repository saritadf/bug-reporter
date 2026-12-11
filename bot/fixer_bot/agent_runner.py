import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

import requests

from .config import (
    AGENT_TIMEOUT_SEC,
    TRIAGE_TIMEOUT_SEC,
    VALIDATION_TIMEOUT_SEC,
    extract_report_focus,
    openai_api_key,
)
from .github_ops import checkout_pull_request_branch, clone_or_update_repo, create_pull_request
from .project_context import command_argv, current_project, is_writable, repo_path, writable_description
from .slack_ops import (
    describe_images_openai_via_base64,
    download_thread_images,
    fetch_thread_context,
    should_use_vision,
    summarize_files,
)


OPENAI_RESPONSES_URL = f"{os.environ.get('OPENAI_API_BASE', 'https://api.openai.com/v1').rstrip('/')}/responses"
MAX_TOOL_ROUNDS = int(os.environ.get("OPENAI_AGENT_MAX_TOOL_ROUNDS", "24"))
OPENAI_RESPONSE_TIMEOUT_SEC = int(os.environ.get("OPENAI_RESPONSE_TIMEOUT_SEC", "300"))
OPENAI_RESPONSE_RETRIES = int(os.environ.get("OPENAI_RESPONSE_RETRIES", "2"))
OPENAI_REPAIR_ATTEMPTS = int(os.environ.get("OPENAI_REPAIR_ATTEMPTS", "2"))
MAX_LIST_FILES = int(os.environ.get("OPENAI_AGENT_LIST_FILE_LIMIT", "200"))
MAX_SEARCH_RESULTS = int(os.environ.get("OPENAI_AGENT_SEARCH_RESULT_LIMIT", "40"))
MAX_READ_LINES = int(os.environ.get("OPENAI_AGENT_READ_LINE_LIMIT", "250"))
RUN_AI_REVIEW = os.environ.get("BOT_RUN_AI_REVIEW", "1").strip().lower() not in ("0", "false", "no")
CSS_VAR_USE_RE = re.compile(r"var\(\s*(--[A-Za-z0-9_-]+)")
CSS_VAR_DEF_RE = re.compile(r"(?<![A-Za-z0-9_-])(--[A-Za-z0-9_-]+)\s*:")


def openai_headers() -> Dict[str, str]:
    return {"Authorization": f"Bearer {openai_api_key()}", "Content-Type": "application/json"}


def create_fix_branch(bug_info: Dict[str, Any]) -> str:
    raw_title = (bug_info.get("title") or "bugfix").strip().lower()
    slug = "".join(ch if ch.isalnum() else "-" for ch in raw_title).strip("-")
    branch_name = f"fix/{(slug[:30] or 'bugfix')}-{int(time.time())}"
    subprocess.run(["git", "checkout", "-b", branch_name], cwd=repo_path(), check=True, capture_output=True, text=True)
    return branch_name


def git_changed_files() -> List[str]:
    result = subprocess.run(["git", "status", "--porcelain"], cwd=repo_path(), check=True, capture_output=True, text=True)
    return [line[3:].strip() for line in result.stdout.splitlines() if line.strip()]


def git_changed_fix_files() -> List[str]:
    """Changed files inside the project's editable paths."""
    return [path for path in git_changed_files() if is_writable(path)]


git_changed_src_files = git_changed_fix_files


def git_diff_summary() -> str:
    changed = git_changed_files()
    if not changed:
        return "No file changes were detected."
    stat = subprocess.run(["git", "diff", "--stat"], cwd=repo_path(), check=False, capture_output=True, text=True)
    summary = (stat.stdout or "").strip()
    if summary:
        return summary
    return "\n".join(f"- {path}" for path in changed)


def validation_commands(changed_files: Optional[List[str]] = None) -> List[List[str]]:
    """The project's verify command (e.g. `npm run build`). None configured: no command validation."""
    argv = command_argv(current_project().verify_command)
    return [argv] if argv else []


def run_validation_commands(changed_src_files: Optional[List[str]] = None) -> List[Dict[str, str]]:
    results: List[Dict[str, str]] = []
    for command in validation_commands(changed_src_files):
        command_str = " ".join(command)
        print(f"VALIDATION_START command={command_str} timeout={VALIDATION_TIMEOUT_SEC}")
        try:
            proc = subprocess.run(
                command,
                cwd=repo_path(),
                check=False,
                capture_output=True,
                text=True,
                timeout=VALIDATION_TIMEOUT_SEC,
            )
            status = "pass" if proc.returncode == 0 else "fail"
            detail = (proc.stderr or proc.stdout or "").strip()
            if len(detail) > 240:
                detail = detail[:240].rstrip() + "..."
            print(f"VALIDATION_DONE command={command_str} status={status}")
            results.append({"command": command_str, "status": status, "detail": detail})
            if status != "pass":
                break
        except subprocess.TimeoutExpired:
            print(f"VALIDATION_DONE command={command_str} status=timeout")
            results.append({"command": command_str, "status": "timeout", "detail": f"Timed out after {VALIDATION_TIMEOUT_SEC}s"})
            break
        except Exception as e:
            print(f"VALIDATION_DONE command={command_str} status=error error={str(e)}")
            results.append({"command": command_str, "status": "error", "detail": str(e)})
            break
    if all_validations_passed(results):
        results.extend(validate_added_css_variables(changed_src_files))
    return results


def validation_lines(results: List[Dict[str, str]]) -> List[str]:
    lines: List[str] = []
    for item in results:
        suffix = f" :: {item.get('detail')}" if item.get("detail") else ""
        lines.append(f"{item.get('command')} :: {item.get('status')}{suffix}")
    return lines


def all_validations_passed(results: List[Dict[str, str]]) -> bool:
    if not results:
        return True
    return all((item.get("status") or "") == "pass" for item in results)


def _collect_defined_css_variables() -> set[str]:
    repo_root = Path(repo_path())
    defined: set[str] = set()
    for root, dirs, files in os.walk(repo_root):
        dirs[:] = [d for d in dirs if d not in {"node_modules", "dist", "build", ".git"}]
        for filename in files:
            if Path(filename).suffix.lower() not in {".css", ".ts", ".tsx", ".js", ".jsx"}:
                continue
            path = Path(root) / filename
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                continue
            defined.update(CSS_VAR_DEF_RE.findall(text))
    return defined


def _added_lines_for_paths(paths: List[str]) -> List[str]:
    if not paths:
        return []
    try:
        proc = subprocess.run(
            ["git", "diff", "--unified=0", "--", *paths],
            cwd=repo_path(),
            check=False,
            capture_output=True,
            text=True,
            timeout=15,
        )
    except Exception:
        return []
    if proc.returncode not in (0, 1):
        return []
    lines: List[str] = []
    for line in (proc.stdout or "").splitlines():
        if line.startswith("+") and not line.startswith("+++"):
            lines.append(line[1:])
    return lines


def validate_added_css_variables(changed_src_files: Optional[List[str]] = None) -> List[Dict[str, str]]:
    paths = [
        path.replace("\\", "/").strip()
        for path in (changed_src_files or [])
        if is_writable(path)
        and Path(path.replace("\\", "/").strip()).suffix.lower() in {".css", ".ts", ".tsx", ".js", ".jsx"}
    ]
    added_lines = _added_lines_for_paths(paths)
    used = sorted({var for line in added_lines for var in CSS_VAR_USE_RE.findall(line)})
    if not used:
        return []
    defined = _collect_defined_css_variables()
    missing = [var for var in used if var not in defined]
    if missing:
        detail = "Undefined CSS custom properties in added lines: " + ", ".join(missing[:8])
        return [{"command": "bot css-token validation", "status": "fail", "detail": detail}]
    return [{"command": "bot css-token validation", "status": "pass", "detail": f"checked {len(used)} CSS custom propert{'y' if len(used) == 1 else 'ies'}"}]


def _safe_repo_path(path: str) -> Path:
    normalized = (path or "").replace("\\", "/").strip().lstrip("/")
    if not normalized:
        raise ValueError("Path is required")
    repo_root = Path(repo_path()).resolve()
    candidate = (repo_root / normalized).resolve()
    if candidate != repo_root and not candidate.is_relative_to(repo_root):
        raise ValueError("Path escapes the repository root")
    return candidate


def _normalize_repo_path(path: str) -> str:
    return str(_safe_repo_path(path).relative_to(Path(repo_path()).resolve())).replace("\\", "/")


def _is_writeable_repo_path(path: str, allowed_write_paths: Optional[List[str]] = None) -> bool:
    normalized = _normalize_repo_path(path)
    if allowed_write_paths is not None:
        return normalized in {item.replace("\\", "/").strip() for item in allowed_write_paths}
    return is_writable(normalized)


def _iter_repo_files(root: str) -> List[str]:
    root_path = _safe_repo_path(root)
    if root_path.is_file():
        return [str(root_path.relative_to(Path(repo_path()).resolve())).replace("\\", "/")]
    if not root_path.exists():
        return []
    paths: List[str] = []
    for path in root_path.rglob("*"):
        if not path.is_file():
            continue
        rel = str(path.relative_to(Path(repo_path()).resolve())).replace("\\", "/")
        if rel.startswith(".git/") or "/node_modules/" in f"/{rel}/":
            continue
        paths.append(rel)
    return sorted(paths)


def tool_list_files(args: Dict[str, Any]) -> Dict[str, Any]:
    root = (args.get("root") or ".").strip()
    limit = min(int(args.get("limit") or MAX_LIST_FILES), MAX_LIST_FILES)
    files = _iter_repo_files(root)
    return {"root": root, "count": len(files), "files": files[:limit]}


def tool_search_code(args: Dict[str, Any]) -> Dict[str, Any]:
    query = (args.get("query") or "").strip()
    roots = args.get("roots") or ["."]
    limit = min(int(args.get("limit") or MAX_SEARCH_RESULTS), MAX_SEARCH_RESULTS)
    if not query:
        return {"query": query, "matches": []}
    root_args: List[str] = []
    for root in roots[:8]:
        normalized = (str(root) or "").strip()
        if normalized:
            root_args.append(normalized)
    if not root_args:
        root_args = ["."]
    command = [
        "rg",
        "--line-number",
        "--with-filename",
        "--ignore-case",
        "--fixed-strings",
        query,
        *root_args,
    ]
    try:
        proc = subprocess.run(command, cwd=repo_path(), check=False, capture_output=True, text=True, timeout=30)
        lines = [line.strip() for line in (proc.stdout or "").splitlines() if line.strip()]
        return {"query": query, "matches": lines[:limit]}
    except FileNotFoundError:
        matches: List[str] = []
        needle = query.lower()
        for root in root_args:
            for rel in _iter_repo_files(root):
                try:
                    with open(os.path.join(repo_path(), rel), "r", encoding="utf-8", errors="ignore") as f:
                        for line_no, raw in enumerate(f, start=1):
                            if needle in raw.lower():
                                matches.append(f"{rel}:{line_no}:{raw.rstrip()}")
                                if len(matches) >= limit:
                                    return {"query": query, "matches": matches}
                except Exception:
                    continue
        return {"query": query, "matches": matches}


def tool_read_file(args: Dict[str, Any]) -> Dict[str, Any]:
    path = _normalize_repo_path(args.get("path") or "")
    start_line = max(1, int(args.get("start_line") or 1))
    end_line = int(args.get("end_line") or (start_line + MAX_READ_LINES - 1))
    end_line = min(end_line, start_line + MAX_READ_LINES - 1)
    safe_path = _safe_repo_path(path)
    with open(safe_path, "r", encoding="utf-8", errors="ignore") as f:
        lines = f.read().splitlines()
    snippet = lines[start_line - 1 : end_line]
    numbered = "\n".join(f"{start_line + index}: {line}" for index, line in enumerate(snippet))
    return {"path": path, "start_line": start_line, "end_line": end_line, "content": numbered}


def tool_write_file(args: Dict[str, Any], allowed_write_paths: Optional[List[str]] = None) -> Dict[str, Any]:
    path = _normalize_repo_path(args.get("path") or "")
    content = args.get("content")
    if not isinstance(content, str):
        raise ValueError("write_file requires string content")
    if not _is_writeable_repo_path(path, allowed_write_paths):
        raise ValueError(f"write_file is not allowed for {path}")
    safe_path = _safe_repo_path(path)
    safe_path.parent.mkdir(parents=True, exist_ok=True)
    with open(safe_path, "w", encoding="utf-8", newline="") as f:
        f.write(content)
    return {"path": path, "bytes_written": len(content.encode('utf-8'))}


def tool_replace_text(args: Dict[str, Any], allowed_write_paths: Optional[List[str]] = None) -> Dict[str, Any]:
    path = _normalize_repo_path(args.get("path") or "")
    search = args.get("search")
    replace = args.get("replace")
    if not isinstance(search, str) or not search:
        raise ValueError("replace_text requires non-empty search text")
    if not isinstance(replace, str):
        raise ValueError("replace_text requires string replace text")
    if not _is_writeable_repo_path(path, allowed_write_paths):
        raise ValueError(f"replace_text is not allowed for {path}")
    safe_path = _safe_repo_path(path)
    with open(safe_path, "r", encoding="utf-8", newline="") as f:
        original = f.read()
    count = original.count(search)
    if count == 0:
        raise ValueError(f"search text not found in {path}")
    if count > 1:
        raise ValueError(f"search text matched {count} times in {path}; provide a more specific search block")
    updated = original.replace(search, replace, 1)
    with open(safe_path, "w", encoding="utf-8", newline="") as f:
        f.write(updated)
    return {"path": path, "replacements": 1, "bytes_written": len(updated.encode("utf-8"))}


def tool_get_changed_files(_: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "changed_files": git_changed_files(),
        "changed_src_files": git_changed_src_files(),
        "changed_fix_files": git_changed_fix_files(),
        "diff_stat": git_diff_summary(),
    }


def tool_read_diff(args: Dict[str, Any]) -> Dict[str, Any]:
    path = (args.get("path") or "").replace("\\", "/").strip()
    command = ["git", "diff", "--"]
    if path:
        command.append(path)
    proc = subprocess.run(command, cwd=repo_path(), check=False, capture_output=True, text=True, timeout=15)
    diff = (proc.stdout or proc.stderr or "").strip()
    if len(diff) > 12000:
        diff = diff[:12000].rstrip() + "\n...diff truncated..."
    return {"path": path or "all", "diff": diff}


def _output_text_from_response(output: List[Dict[str, Any]]) -> str:
    texts: List[str] = []
    for item in output or []:
        if item.get("type") != "message":
            continue
        for content in item.get("content") or []:
            if content.get("type") in {"output_text", "text"}:
                text = (content.get("text") or "").strip()
                if text:
                    texts.append(text)
    return "\n".join(texts).strip()


def _responses_request(
    model: str,
    instructions: str,
    tools: List[Dict[str, Any]],
    input_items: List[Dict[str, Any]],
    timeout_sec: int,
    progress_callback: Optional[Callable[[str], None]] = None,
) -> Dict[str, Any]:
    payload = {
        "model": model,
        "instructions": instructions,
        "input": input_items,
        "tools": tools,
    }
    attempts = max(1, OPENAI_RESPONSE_RETRIES + 1)
    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            resp = requests.post(OPENAI_RESPONSES_URL, headers=openai_headers(), json=payload, timeout=timeout_sec)
            resp.raise_for_status()
            return resp.json()
        except (requests.Timeout, requests.ConnectionError) as e:
            last_error = e
            if attempt >= attempts:
                break
            if progress_callback:
                try:
                    progress_callback(f"OpenAI request timed out; retrying ({attempt}/{attempts - 1})...")
                except Exception:
                    pass
            time.sleep(min(8, 2 * attempt))
    if last_error:
        raise last_error
    raise RuntimeError("OpenAI request failed without a captured error.")


def _tool_schema(name: str, description: str, properties: Dict[str, Any], required: Optional[List[str]] = None) -> Dict[str, Any]:
    return {
        "type": "function",
        "name": name,
        "description": description,
        "parameters": {
            "type": "object",
            "properties": properties,
            "required": required or [],
            "additionalProperties": False,
        },
    }


def _read_tools() -> List[Dict[str, Any]]:
    return [
        _tool_schema(
            "list_files",
            "List repository files under a root directory.",
            {"root": {"type": "string"}, "limit": {"type": "integer"}},
        ),
        _tool_schema(
            "search_code",
            "Search source code for a literal query string.",
            {
                "query": {"type": "string"},
                "roots": {"type": "array", "items": {"type": "string"}},
                "limit": {"type": "integer"},
            },
            ["query"],
        ),
        _tool_schema(
            "read_file",
            "Read a file from the repository with line numbers.",
            {
                "path": {"type": "string"},
                "start_line": {"type": "integer"},
                "end_line": {"type": "integer"},
            },
            ["path"],
        ),
        _tool_schema("get_changed_files", "Inspect the current working tree changes.", {}),
        _tool_schema(
            "read_diff",
            "Read the current git diff, optionally scoped to one repository file.",
            {"path": {"type": "string"}},
        ),
    ]


def _triage_tools() -> List[Dict[str, Any]]:
    return _read_tools() + [
        _tool_schema(
            "request_clarification",
            "Ask the Slack user up to 2 short questions about intended product behavior.",
            {"questions": {"type": "array", "items": {"type": "string"}}},
            ["questions"],
        ),
        _tool_schema(
            "ready_to_fix",
            "Signal that the bug is clear enough to fix after repository investigation.",
            {
                "notes": {"type": "string"},
                "evidence": {"type": "array", "items": {"type": "string"}},
            },
            ["evidence"],
        ),
    ]


def _fix_tools() -> List[Dict[str, Any]]:
    return _read_tools() + [
        _tool_schema(
            "replace_text",
            "Replace one exact text block in an existing repository file. Prefer this for focused edits.",
            {"path": {"type": "string"}, "search": {"type": "string"}, "replace": {"type": "string"}},
            ["path", "search", "replace"],
        ),
        _tool_schema(
            "write_file",
            "Write full file contents. Use only for creating a new file or when replace_text cannot safely express the edit.",
            {"path": {"type": "string"}, "content": {"type": "string"}},
            ["path", "content"],
        ),
        _tool_schema(
            "submit_fix",
            "Finish the fixing pass.",
            {
                "status": {"type": "string", "enum": ["success", "blocked"]},
                "summary": {"type": "string"},
                "evidence": {"type": "array", "items": {"type": "string"}},
                "validation": {"type": "array", "items": {"type": "string"}},
            },
            ["status", "summary", "evidence", "validation"],
        ),
    ]


def _review_tools() -> List[Dict[str, Any]]:
    return _read_tools() + [
        _tool_schema(
            "submit_review",
            "Finish the pre-PR review.",
            {
                "status": {"type": "string", "enum": ["approve", "reject"]},
                "summary": {"type": "string"},
                "findings": {"type": "array", "items": {"type": "string"}},
            },
            ["status", "summary", "findings"],
        ),
    ]


def _tool_output_item(call_id: str, output: Any) -> Dict[str, Any]:
    rendered = output if isinstance(output, str) else json.dumps(output, ensure_ascii=True)
    return {"type": "function_call_output", "call_id": call_id, "output": rendered}


def _run_tool_agent(
    *,
    model: str,
    instructions: str,
    prompt: str,
    tools: List[Dict[str, Any]],
    timeout_sec: int,
    progress_callback: Optional[Callable[[str], None]] = None,
    heartbeat_text: str = "",
    allowed_write_paths: Optional[List[str]] = None,
) -> Dict[str, Any]:
    input_items: List[Dict[str, Any]] = [{"role": "user", "content": [{"type": "input_text", "text": prompt}]}]
    started_at = time.time()
    last_heartbeat_at = started_at
    used_search_or_diff = False
    used_read = False
    wrote_changes = False
    reviewed_diff_after_write = False
    for round_index in range(1, MAX_TOOL_ROUNDS + 1):
        remaining = timeout_sec - int(time.time() - started_at)
        if remaining <= 0:
            raise subprocess.TimeoutExpired(["openai-responses"], timeout_sec)
        if progress_callback and heartbeat_text and (time.time() - last_heartbeat_at) >= 120:
            try:
                progress_callback(heartbeat_text)
            except Exception:
                pass
            last_heartbeat_at = time.time()
        response = _responses_request(
            model=model,
            instructions=instructions,
            tools=tools,
            input_items=input_items,
            timeout_sec=min(max(45, remaining), OPENAI_RESPONSE_TIMEOUT_SEC),
            progress_callback=progress_callback,
        )
        output_items = response.get("output") or []
        input_items.extend(output_items)
        final_text = (response.get("output_text") or "").strip() or _output_text_from_response(output_items)
        tool_calls = [item for item in output_items if item.get("type") == "function_call"]
        if not tool_calls:
            return {"kind": "text", "text": final_text, "rounds": round_index}
        tool_outputs: List[Dict[str, Any]] = []
        for call in tool_calls:
            name = call.get("name") or ""
            call_id = call.get("call_id") or ""
            try:
                args = json.loads(call.get("arguments") or "{}")
                if name == "list_files":
                    tool_outputs.append(_tool_output_item(call_id, tool_list_files(args)))
                    continue
                if name == "search_code":
                    used_search_or_diff = True
                    tool_outputs.append(_tool_output_item(call_id, tool_search_code(args)))
                    continue
                if name == "read_file":
                    used_read = True
                    tool_outputs.append(_tool_output_item(call_id, tool_read_file(args)))
                    continue
                if name == "get_changed_files":
                    used_search_or_diff = True
                    if wrote_changes:
                        reviewed_diff_after_write = True
                    tool_outputs.append(_tool_output_item(call_id, tool_get_changed_files(args)))
                    continue
                if name == "read_diff":
                    used_search_or_diff = True
                    if wrote_changes:
                        reviewed_diff_after_write = True
                    tool_outputs.append(_tool_output_item(call_id, tool_read_diff(args)))
                    continue
                if name == "write_file":
                    if not (used_search_or_diff and used_read):
                        tool_outputs.append(_tool_output_item(call_id, {"error": "Investigate before editing: use search_code or get_changed_files, then read_file on the relevant file."}))
                        continue
                    tool_outputs.append(_tool_output_item(call_id, tool_write_file(args, allowed_write_paths=allowed_write_paths)))
                    wrote_changes = True
                    reviewed_diff_after_write = False
                    continue
                if name == "replace_text":
                    if not (used_search_or_diff and used_read):
                        tool_outputs.append(_tool_output_item(call_id, {"error": "Investigate before editing: use search_code or get_changed_files, then read_file on the relevant file."}))
                        continue
                    tool_outputs.append(_tool_output_item(call_id, tool_replace_text(args, allowed_write_paths=allowed_write_paths)))
                    wrote_changes = True
                    reviewed_diff_after_write = False
                    continue
                if name == "request_clarification":
                    return {"kind": "clarification", "questions": (args.get("questions") or [])[:2], "rounds": round_index}
                if name == "ready_to_fix":
                    return {
                        "kind": "ready",
                        "notes": (args.get("notes") or "").strip(),
                        "evidence": [str(item).strip() for item in (args.get("evidence") or []) if str(item).strip()],
                        "rounds": round_index,
                    }
                if name == "submit_fix":
                    if wrote_changes and not reviewed_diff_after_write:
                        tool_outputs.append(_tool_output_item(call_id, {"error": "Review your own edit before submitting: call get_changed_files or read_diff after the final edit."}))
                        continue
                    return {
                        "kind": "fix_result",
                        "status": (args.get("status") or "").strip().lower(),
                        "summary": (args.get("summary") or "").strip(),
                        "evidence": [str(item).strip() for item in (args.get("evidence") or []) if str(item).strip()],
                        "validation": [str(item).strip() for item in (args.get("validation") or []) if str(item).strip()],
                        "rounds": round_index,
                        "text": final_text,
                    }
                if name == "submit_review":
                    if not (used_search_or_diff and used_read):
                        tool_outputs.append(_tool_output_item(call_id, {"error": "Review before approving: use search_code/read_diff or get_changed_files, then read_file on the relevant changed or owning file."}))
                        continue
                    return {
                        "kind": "review_result",
                        "status": (args.get("status") or "").strip().lower(),
                        "summary": (args.get("summary") or "").strip(),
                        "findings": [str(item).strip() for item in (args.get("findings") or []) if str(item).strip()],
                        "rounds": round_index,
                        "text": final_text,
                    }
                tool_outputs.append(_tool_output_item(call_id, {"error": f"Unsupported tool call: {name}"}))
            except Exception as e:
                tool_outputs.append(_tool_output_item(call_id, {"error": str(e), "tool": name}))
        input_items.extend(tool_outputs)
    return {"kind": "error", "text": "The agent exceeded the maximum number of tool rounds."}


def build_triage_prompt(bug_info: Dict[str, Any], report_text: str, thread_context: Dict[str, Any], screenshot_notes: str) -> str:
    return f"""
Bug report:
{extract_report_focus(report_text, bug_info.get("sections"))}

Full thread context:
{thread_context.get("text") or "None"}

Attached files:
{summarize_files(thread_context.get("files") or [])}

Screenshot notes:
{screenshot_notes or "None"}
""".strip()


def triage_instructions() -> str:
    return project_brief() + "\n\n" + """
You are the Slack bug-fixing agent for this repository.

Your job in triage:
1. Inspect the bug report and thread context.
2. Explore the repository with the available tools.
3. Build a short evidence trail before deciding whether the issue is ready.
4. For non-trivial behavior bugs, trace the likely data/control flow from the reported user action to the broken output.
5. Decide whether one short product clarification is truly needed.

Rules:
- Ask at most 2 questions total.
- Ask only about intended behavior or UX.
- Never ask the Slack user for files, code snippets, screenshots, or repo access.
- Before calling ready_to_fix, use search_code/read_file to identify the reported route/page, the component that renders the affected UI, and the relevant token/style source when applicable.
- ready_to_fix.evidence must include concrete repo facts, such as searches performed, files read, route/component mapping, and token/style definitions found.
- For workflow bugs, evidence must include the actual path through the app, e.g. user action -> API/hook -> stored data shape -> rendering/generation decision. Do not stop at a helper with a similar name unless you proved it is called by that workflow.
- If the report already names a design system token, theme, route, or screenshot reference, inspect the repository and avoid asking for exact colors or implementation details.
- When the report uses informal token/theme names, map them to the actual design-token files, theme utilities, or CSS variables present in the repository. Do not invent a literal CSS variable from the user's wording.
- When the bug mentions legacy/current theme behavior, compare the active token/theme definitions before deciding what to edit.
- Prefer proceeding when the missing detail can be inferred from existing code, token names, or nearby UI patterns.
- If the bug is clear enough to fix, call ready_to_fix.
- If clarification is required, call request_clarification with concise questions.
""".strip()


def build_fix_prompt(bug_info: Dict[str, Any], report_text: str, thread_context: Dict[str, Any], screenshot_notes: str) -> str:
    return f"""
Bug report:
{extract_report_focus(report_text, bug_info.get("sections"))}

Full thread context:
{thread_context.get("text") or "None"}

Attached files:
{summarize_files(thread_context.get("files") or [])}

Screenshot notes:
{screenshot_notes or "None"}
""".strip()


def project_brief() -> str:
    project = current_project()
    verify = project.verify_command or "none (the repository has no build/test command)"
    return (
        f"Project: {project.name} ({project.github_repo}, base branch {project.base_branch}).\n"
        f"Editable paths: {writable_description()}. Verification command: {verify}."
    )


def fix_instructions() -> str:
    return project_brief() + "\n\n" + """
You are the Slack bug-fixing agent for this repository.

Your job:
1. Inspect the bug report and explore the repository freely with the tools.
2. Before editing, collect evidence like a careful code reviewer:
   - reported route/page and how it maps to the rendering component
   - searches performed for likely component names/selectors/tokens
   - files read and why the chosen file is the right one
   - existing token/style definitions being reused
3. For behavior/workflow bugs, trace the real app flow from user action to output before editing:
   - entry point/route/component
   - API/hook/helper that produces or mutates the data
   - stored data fields or props involved
   - final render/prompt/cache/decision that causes the bug
4. Make the smallest correct code change inside the editable paths listed above.
5. Prefer replace_text with an exact, unique search block for final edits.
6. Use write_file only for new files or when replace_text cannot safely express the edit.
7. When finished, call submit_fix with status=success.
8. If you cannot safely fix the issue, call submit_fix with status=blocked.

Rules:
- Do not ask the user for files, code snippets, or repo access.
- Prefer focused edits over broad refactors.
- Do not edit deployment or bot files unless the bug is explicitly about them.
- Use the route/page in the report to find the code that actually renders the broken UI. Do not edit a similarly named shared component unless it is used by that route.
- Do not patch a downstream helper or a similarly named function unless you can prove it is called by the reported workflow. If the bug starts in a scan/API/generated-media flow, trace that flow all the way to the final decision.
- For design-token fixes, map informal user wording to actual tokens/theme files in the repo. Before adding any CSS custom property usage, verify that the variable is defined.
- For surface/background fixes, prefer existing semantic surface/background tokens. Do not use effect/animation/filter tokens as a visible surface unless you inspected their definitions and confirmed they provide the requested visible surface.
- For generated media/image bugs, identify and validate the final prompt/presentation/cache decision for the reported label/category pair.
- After editing, use get_changed_files/read_diff to review your own diff before submit_fix.
- submit_fix.evidence must be specific and reviewable. Include file paths and the searches/read results that justify the edited file.
- submit_fix.validation must include at least one scenario-specific assertion that mirrors the bug report, not just "lint passed". Prefer a real unit/script validation when the repo already has a suitable test runner or exposed pure helper. If not, provide a source-level scenario validation with the exact input, code path, and expected output decision verified from the changed source.
- Do not add obvious comments that merely restate the code or bug report. Add a code comment only when it explains non-obvious behavior, a constraint, or a workaround that future maintainers would otherwise miss.
- Do not commit or push.
- Leave the working tree with the final edits only.
""".strip()


def build_validation_repair_prompt(
    bug_info: Dict[str, Any],
    report_text: str,
    thread_context: Dict[str, Any],
    screenshot_notes: str,
    validation_summary: List[str],
) -> str:
    failures = "\n".join(f"- {line}" for line in validation_summary[:6]) or "- None"
    return f"""
Original bug report:
{extract_report_focus(report_text, bug_info.get("sections"))}

Full thread context:
{thread_context.get("text") or "None"}

Screenshot notes:
{screenshot_notes or "None"}

Validation failures:
{failures}
""".strip()


def build_no_change_retry_prompt(
    bug_info: Dict[str, Any],
    report_text: str,
    thread_context: Dict[str, Any],
    screenshot_notes: str,
    previous_result: Dict[str, Any],
) -> str:
    evidence = "\n".join(f"- {item}" for item in (previous_result.get("evidence") or [])[:8]) or "- None"
    validation = "\n".join(f"- {item}" for item in (previous_result.get("validation") or [])[:6]) or "- None"
    changed = "\n".join(f"- {path}" for path in git_changed_files()) or "- None"
    return f"""
Original bug report:
{extract_report_focus(report_text, bug_info.get("sections"))}

Full thread context:
{thread_context.get("text") or "None"}

Screenshot notes:
{screenshot_notes or "None"}

Your previous fix attempt returned success, but bot-side validation found no changed files inside the editable paths ({writable_description()}).

Previous summary:
{previous_result.get("summary") or "None"}

Previous evidence:
{evidence}

Previous validation:
{validation}

Current changed files:
{changed}

Current diff:
{tool_read_diff({}).get("diff") or "No diff"}

Do one of these now:
- Make the smallest real code/data change inside the editable paths that fixes the reported bug.
- Or call submit_fix with status=blocked and a concrete reason if the report cannot be fixed safely from the repository context.
""".strip()


def repair_instructions() -> str:
    return """
You already attempted the bug fix, but bot-side validation failed.

Your job:
- Inspect the changed files and current diff.
- Repair every validation failure in the provided log without undoing the intended bug fix.
- For lint/type errors, make the minimal mechanical correction first. For example, remove unused variables/imports or use the existing variable only when it is genuinely needed.
- Keep edits as small as possible.
- If validation reports an undefined CSS custom property, replace it with an existing design token after verifying the token definition in the repo.
- Re-check that the edited file is actually used by the reported route/page.
- If a visual/background fix uses a CSS token, verify the token's actual value/alias in the repo's token/theme definitions and reject transparent/effect-only tokens when the report asks for a visible surface.
- Preserve or update the scenario-specific validation. The repaired fix still needs a validation item that mirrors the original bug report.
- Finish by calling submit_fix.
""".strip()


def build_pre_pr_review_prompt(
    bug_info: Dict[str, Any],
    report_text: str,
    thread_context: Dict[str, Any],
    screenshot_notes: str,
    evidence_summary: List[str],
    validation_summary: List[str],
) -> str:
    evidence = "\n".join(f"- {line}" for line in evidence_summary[:12]) or "- None"
    validation = "\n".join(f"- {line}" for line in validation_summary[:8]) or "- None"
    return f"""
Bug report:
{extract_report_focus(report_text, bug_info.get("sections"))}

Full thread context:
{thread_context.get("text") or "None"}

Screenshot notes:
{screenshot_notes or "None"}

Agent investigation evidence:
{evidence}

Bot validation:
{validation}

Current diff:
{tool_read_diff({}).get("diff") or "No diff"}
""".strip()


def pre_pr_review_instructions() -> str:
    return """
You are the final code reviewer for an automated Slack bug fix before a PR is opened.

Your job:
1. Review the bug report, investigation evidence, validation output, and current git diff.
2. Use read-only tools to verify route/component ownership, changed-file context, and any token/API/data contract touched by the diff.
3. Verify the agent traced the real user workflow from entry point to broken output for behavior bugs.
4. Approve only if the diff plausibly fixes the reported bug with a focused, repo-consistent change.
5. Reject if the agent edited a file that is not connected to the reported route/page, patched a helper that is not proven to be in the reported workflow, invented an undefined token, changed too much, ignored the screenshot/report, added unnecessary comments, or provided weak evidence.

Rules:
- Be skeptical. A passing lint check is not enough.
- For design-token/theme bugs, map informal user wording to actual repo token/theme definitions; reject invented literal CSS variables.
- For background/surface bugs, inspect the actual chosen token value/alias. Reject fixes that use transparent/effect-only tokens when the report asks for a visible surface.
- For generated media/image bugs, verify the final prompt/presentation/cache decision for the reported label/category pair. Reject fixes that only change an upstream/downstream category helper without proving that helper is used by the reported scan/generation flow.
- Reject fixes that lack a scenario-specific validation item mirroring the bug report. Prefer a small unit/script check when the repo already supports it, but do not require new test infrastructure for focused fixes. A clear source-level validation is acceptable when it states the exact input, code path, and output decision verified from the diff/read files.
- Reject obvious comments that simply restate the code or report, especially in small style fixes.
- You must call read_diff or get_changed_files, then read_file on the relevant owning/changed file before submit_review.
- Do not edit files.
- Finish by calling submit_review.
""".strip()


def maybe_get_screenshot_notes(bug_info: Dict[str, Any], files: List[Dict[str, Any]]) -> Dict[str, Any]:
    images = download_thread_images(files)
    try:
        paths = images.get("paths") or []
        if not paths or not should_use_vision(bug_info, paths):
            return {"images": images, "notes": ""}
        return {"images": images, "notes": describe_images_openai_via_base64(paths)}
    except Exception:
        return {"images": images, "notes": ""}


def run_triage(
    bug_info: Dict[str, Any],
    report_text: str,
    model: str,
    thread_context: Dict[str, Any],
    screenshot_notes: str,
) -> Dict[str, Any]:
    result = _run_tool_agent(
        model=model,
        instructions=triage_instructions(),
        prompt=build_triage_prompt(bug_info, report_text, thread_context, screenshot_notes),
        tools=_triage_tools(),
        timeout_sec=TRIAGE_TIMEOUT_SEC,
    )
    if result.get("kind") == "clarification":
        questions = [question for question in (result.get("questions") or []) if question.strip()]
        return {"needs_clarification": bool(questions), "questions": questions[:2], "raw_output": "", "returncode": 0}
    return {"needs_clarification": False, "questions": [], "raw_output": result.get("text") or "", "returncode": 0}


def _should_auto_answer_theme_clarification(
    bug_info: Dict[str, Any],
    report_text: str,
    questions: List[str],
) -> bool:
    report_blob = f"{bug_info.get('title') or ''}\n{report_text or ''}".lower()
    question_blob = "\n".join(questions or []).lower()
    report_mentions_theme = any(
        token in report_blob
        for token in (
            "tokenv2",
            "token v2",
            "theme",
            "design token",
            "surface",
            "background",
        )
    )
    questions_are_theme_details = any(
        token in question_blob
        for token in (
            "color",
            "shade",
            "token",
            "background",
            "style",
            "surface",
        )
    )
    return report_mentions_theme and questions_are_theme_details


def _append_auto_theme_clarification(report_text: str) -> str:
    clarification = (
        "Auto-clarification: infer the exact token from the existing design-token/theme code. "
        "Use the established surface/background token or nearby UI pattern; do not choose a custom color. "
        "Only fix the reported element unless the code requires a tiny shared-token adjustment."
    )
    if clarification.lower() in (report_text or "").lower():
        return report_text
    return f"{(report_text or '').strip()}\n\n{clarification}".strip()


def run_fix_pass(
    *,
    bug_info: Dict[str, Any],
    report_text: str,
    model: str,
    thread_context: Dict[str, Any],
    screenshot_notes: str,
    progress_callback: Optional[Callable[[str], None]],
    heartbeat_text: str,
    prompt_builder: Callable[[], str],
    instructions: str,
    allowed_write_paths: Optional[List[str]] = None,
) -> Dict[str, Any]:
    return _run_tool_agent(
        model=model,
        instructions=instructions,
        prompt=prompt_builder(),
        tools=_fix_tools(),
        timeout_sec=AGENT_TIMEOUT_SEC,
        progress_callback=progress_callback,
        heartbeat_text=heartbeat_text,
        allowed_write_paths=allowed_write_paths,
    )


def run_pre_pr_review(
    *,
    bug_info: Dict[str, Any],
    report_text: str,
    model: str,
    thread_context: Dict[str, Any],
    screenshot_notes: str,
    evidence_summary: List[str],
    validation_summary: List[str],
    progress_callback: Optional[Callable[[str], None]],
) -> Dict[str, Any]:
    return _run_tool_agent(
        model=model,
        instructions=pre_pr_review_instructions(),
        prompt=build_pre_pr_review_prompt(
            bug_info,
            report_text,
            thread_context,
            screenshot_notes,
            evidence_summary,
            validation_summary,
        ),
        tools=_review_tools(),
        timeout_sec=min(TRIAGE_TIMEOUT_SEC, 240),
        progress_callback=progress_callback,
        heartbeat_text="Reviewing the proposed fix before opening a PR...",
    )


def run_agentic_fix(
    bug_info: Dict[str, Any],
    report_text: str,
    model: str,
    progress_callback: Optional[Callable[[str], None]] = None,
) -> Dict[str, Any]:
    return run_openai_tool_fix(bug_info, report_text, model, progress_callback=progress_callback)


def _commit_push_pr(
    *,
    branch_name: str,
    bug_info: Dict[str, Any],
    report_text: str,
    summary: str,
    validation_summary: List[str],
    evidence_summary: Optional[List[str]] = None,
    existing_pr_url: str = "",
) -> Dict[str, Any]:
    subprocess.run(["git", "add", "."], cwd=repo_path(), check=True, capture_output=True, text=True)
    commit_title = (bug_info.get("title") or "bug fix").strip()
    subprocess.run(
        ["git", "commit", "-m", f"fix: {commit_title[:120]}"],
        cwd=repo_path(),
        check=True,
        capture_output=True,
        text=True,
    )
    subprocess.run(
        ["git", "push", "-u", "origin", branch_name],
        cwd=repo_path(),
        check=True,
        capture_output=True,
        text=True,
    )
    if existing_pr_url:
        return {"success": True, "pr_url": existing_pr_url, "branch": branch_name, "updated_existing_pr": True}
    focused_report = extract_report_focus(report_text, bug_info.get("sections"))
    pr_data = create_pull_request(branch_name, bug_info, summary, focused_report, validation_summary, evidence_summary or [])
    if not pr_data.get("success"):
        return {"success": False, "error": pr_data.get("error") or "Could not create the PR", "branch": branch_name}
    return {"success": True, "pr_url": pr_data.get("url") or "", "branch": branch_name}


def run_openai_tool_fix(
    bug_info: Dict[str, Any],
    report_text: str,
    model: str,
    progress_callback: Optional[Callable[[str], None]] = None,
) -> Dict[str, Any]:
    images_dir = None

    def progress(text: str) -> None:
        if progress_callback:
            try:
                progress_callback(text)
            except Exception:
                pass

    try:
        progress("Preparing repository...")
        clone_or_update_repo()

        progress("Reading Slack thread context...")
        thread_context = fetch_thread_context(bug_info.get("channel", ""), bug_info.get("thread_ts", ""))
        screenshot_payload = maybe_get_screenshot_notes(bug_info, thread_context.get("files") or [])
        images_dir = (screenshot_payload.get("images") or {}).get("dir")
        screenshot_notes = screenshot_payload.get("notes") or ""
        triage_evidence: List[str] = []

        if bug_info.get("skip_triage"):
            progress("Clarification received; continuing directly to the fix.")
        else:
            progress("Triaging with OpenAI tools...")
            triage = run_triage(bug_info, report_text, model, thread_context, screenshot_notes)
            if triage.get("needs_clarification"):
                questions = triage.get("questions") or []
                if _should_auto_answer_theme_clarification(bug_info, report_text, questions):
                    progress("Theme/token clarification inferred from the report; continuing without asking.")
                    report_text = _append_auto_theme_clarification(report_text)
                else:
                    return {
                        "success": False,
                        "needs_clarification": True,
                        "questions": questions,
                        "model": model,
                        "runner": "openai",
                    }
            else:
                triage_evidence = [str(item).strip() for item in (triage.get("evidence") or []) if str(item).strip()]
        existing_pr_number = int(bug_info.get("existing_pr_number") or 0)
        existing_pr_url = ""
        if existing_pr_number:
            progress(f"Updating existing PR #{existing_pr_number}...")
            branch_result = checkout_pull_request_branch(existing_pr_number)
            if not branch_result.get("success"):
                return {
                    "success": False,
                    "error": branch_result.get("error") or f"Could not check out PR #{existing_pr_number}.",
                    "model": model,
                    "runner": "openai",
                }
            branch_name = branch_result.get("branch") or ""
            existing_pr_url = branch_result.get("url") or ""
        else:
            branch_name = create_fix_branch(bug_info)
        progress("Fixing with OpenAI tools...")
        fix_result = run_fix_pass(
            bug_info=bug_info,
            report_text=report_text,
            model=model,
            thread_context=thread_context,
            screenshot_notes=screenshot_notes,
            progress_callback=progress_callback,
            heartbeat_text="Still working through the code fix...",
            prompt_builder=lambda: build_fix_prompt(bug_info, report_text, thread_context, screenshot_notes),
            instructions=fix_instructions(),
        )
        if fix_result.get("kind") != "fix_result" or fix_result.get("status") != "success":
            return {
                "success": False,
                "error": fix_result.get("summary") or fix_result.get("text") or "OpenAI could not complete the fix.",
                "branch": branch_name,
                "model": model,
            }
        fix_evidence = [str(item).strip() for item in (fix_result.get("evidence") or []) if str(item).strip()]
        if not fix_evidence:
            return {
                "success": False,
                "error": "OpenAI did not provide enough repository evidence to justify the fix. No PR was opened.",
                "branch": branch_name,
                "model": model,
            }
        agent_validation = [str(item).strip() for item in (fix_result.get("validation") or []) if str(item).strip()]
        if not agent_validation:
            return {
                "success": False,
                "error": "OpenAI did not provide a scenario-specific validation for the reported bug. No PR was opened.",
                "branch": branch_name,
                "model": model,
            }

        changed_fix = git_changed_fix_files()
        if not changed_fix:
            progress("No app files changed; asking OpenAI to make the fix explicit...")
            no_change_retry = run_fix_pass(
                bug_info=bug_info,
                report_text=report_text,
                model=model,
                thread_context=thread_context,
                screenshot_notes=screenshot_notes,
                progress_callback=progress_callback,
                heartbeat_text="Still working through the code fix...",
                prompt_builder=lambda: build_no_change_retry_prompt(
                    bug_info,
                    report_text,
                    thread_context,
                    screenshot_notes,
                    fix_result,
                ),
                instructions=fix_instructions(),
            )
            if no_change_retry.get("kind") != "fix_result" or no_change_retry.get("status") != "success":
                return {
                    "success": False,
                    "error": no_change_retry.get("summary") or no_change_retry.get("text") or "OpenAI did not produce a code/data change.",
                    "branch": branch_name,
                    "model": model,
                }
            retry_evidence = [str(item).strip() for item in (no_change_retry.get("evidence") or []) if str(item).strip()]
            fix_evidence.extend(retry_evidence)
            retry_validation = [str(item).strip() for item in (no_change_retry.get("validation") or []) if str(item).strip()]
            if retry_validation:
                agent_validation = retry_validation
            fix_result = no_change_retry
            changed_fix = git_changed_fix_files()
            if not changed_fix:
                changed = git_changed_files()
                changed_note = f" Changed files: {', '.join(changed)}." if changed else ""
                return {
                    "success": False,
                    "error": f"The agent did not modify any files inside the editable paths ({writable_description()}).{changed_note}",
                    "branch": branch_name,
                    "model": model,
                }

        changed_src = git_changed_src_files()

        progress("Running the project verification..." if current_project().verify_command else "No verification command for this project; skipping build checks.")
        validation_results = run_validation_commands(changed_src)
        validation_summary = validation_lines(validation_results)

        repair_attempt = 0
        while not all_validations_passed(validation_results) and repair_attempt < max(1, OPENAI_REPAIR_ATTEMPTS):
            repair_attempt += 1
            progress(
                "Validation failed; asking OpenAI to repair the change..."
                if repair_attempt == 1
                else f"Validation still failed; asking OpenAI to repair again ({repair_attempt}/{OPENAI_REPAIR_ATTEMPTS})..."
            )
            current_validation_summary = list(validation_summary)
            repair_result = run_fix_pass(
                bug_info=bug_info,
                report_text=report_text,
                model=model,
                thread_context=thread_context,
                screenshot_notes=screenshot_notes,
                progress_callback=progress_callback,
                heartbeat_text="Repairing validation failures...",
                prompt_builder=lambda current=current_validation_summary: build_validation_repair_prompt(
                    bug_info,
                    report_text,
                    thread_context,
                    screenshot_notes,
                    current,
                ),
                instructions=repair_instructions(),
            )
            if repair_result.get("kind") != "fix_result" or repair_result.get("status") != "success":
                return {
                    "success": False,
                    "error": repair_result.get("summary") or "Validation failed and repair did not complete.",
                    "validation_lines": validation_summary,
                    "branch": branch_name,
                    "model": model,
                }
            repair_evidence = [str(item).strip() for item in (repair_result.get("evidence") or []) if str(item).strip()]
            fix_evidence.extend(repair_evidence)
            repair_validation = [str(item).strip() for item in (repair_result.get("validation") or []) if str(item).strip()]
            if repair_validation:
                agent_validation = repair_validation
            changed_src = git_changed_src_files()
            validation_results = run_validation_commands(changed_src)
            validation_summary = validation_lines(validation_results)

        if not all_validations_passed(validation_results):
            return {
                "success": False,
                "error": "Technical validation failed. No PR was opened.",
                "validation_lines": validation_summary,
                "branch": branch_name,
                "model": model,
            }

        summary = (fix_result.get("summary") or "").strip() or git_diff_summary()
        evidence_summary = [*triage_evidence, *fix_evidence]
        pr_validation_summary = [f"agent: {line}" for line in agent_validation[:6]] + validation_summary
        review_findings: List[str] = []
        if RUN_AI_REVIEW:
            progress("Reviewing the proposed fix before opening a PR...")
            review_result = run_pre_pr_review(
                bug_info=bug_info,
                report_text=report_text,
                model=model,
                thread_context=thread_context,
                screenshot_notes=screenshot_notes,
                evidence_summary=evidence_summary,
                validation_summary=pr_validation_summary,
                progress_callback=progress_callback,
            )
            review_findings = [str(item).strip() for item in (review_result.get("findings") or []) if str(item).strip()]
            if review_result.get("kind") != "review_result" or review_result.get("status") != "approve":
                detail = (review_result.get("summary") or "Pre-PR review rejected the proposed fix.").strip()
                if review_findings:
                    detail = detail + "\n\n" + "\n".join(f"- {item}" for item in review_findings[:6])
                return {
                    "success": False,
                    "error": detail,
                    "validation_lines": validation_summary,
                    "branch": branch_name,
                    "model": model,
                }
            evidence_summary.extend(f"Pre-PR review: {item}" for item in review_findings[:4])
        progress("Updating pull request..." if existing_pr_url else "Opening pull request...")
        pr_result = _commit_push_pr(
            branch_name=branch_name,
            bug_info=bug_info,
            report_text=report_text,
            summary=summary,
            validation_summary=pr_validation_summary,
            evidence_summary=evidence_summary,
            existing_pr_url=existing_pr_url,
        )
        if not pr_result.get("success"):
            return {**pr_result, "model": model}
        return {
            "success": True,
            "pr_url": pr_result.get("pr_url") or "",
            "branch": branch_name,
            "model": model,
            "runner": "openai",
            "summary": summary,
            "changed_files": git_changed_files(),
            "validation_lines": validation_summary,
            "evidence_lines": evidence_summary,
            "agent_validation_lines": agent_validation,
            "updated_existing_pr": bool(existing_pr_url),
        }
    except Exception as e:
        return {"success": False, "error": str(e), "model": model, "runner": "openai"}
    finally:
        if images_dir:
            shutil.rmtree(images_dir, ignore_errors=True)
