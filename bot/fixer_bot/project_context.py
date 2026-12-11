"""Per-job project context.

Each fix job runs for one registered project (bug_reporter.projects), named by the signed grant in the
report. Everything repo-specific (checkout path, GitHub repo, base branch, editable paths, install and
verify commands) is read from here instead of process-wide settings, so one bot serves every project.
"""
import contextvars
import os
import posixpath
import re
import shlex
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any, Dict, Iterator, List, Optional, Tuple

REPOS_ROOT = os.environ.get("BOT_REPOS_ROOT", "/tmp/bug-fixer/repos")
DEFAULT_WRITABLE_PATHS: Tuple[str, ...] = ("src/", "data/")


@dataclass(frozen=True)
class ProjectContext:
    id: str
    name: str
    github_repo: str
    base_branch: str = "main"
    install_command: Optional[str] = None
    verify_command: Optional[str] = None
    writable_paths: Tuple[str, ...] = field(default_factory=lambda: DEFAULT_WRITABLE_PATHS)

    @property
    def repo_path(self) -> str:
        return os.path.join(REPOS_ROOT, self.github_repo.replace("/", "__"))

    @staticmethod
    def from_service(data: Dict[str, Any]) -> "ProjectContext":
        repo = str(data.get("githubRepo") or "")
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
            raise ValueError(f"Invalid githubRepo for project {data.get('id')!r}")
        paths = tuple(str(item) for item in (data.get("writablePaths") or DEFAULT_WRITABLE_PATHS))
        return ProjectContext(
            id=str(data.get("id") or ""),
            name=str(data.get("name") or data.get("id") or ""),
            github_repo=repo,
            base_branch=str(data.get("baseBranch") or "main"),
            install_command=(str(data["installCommand"]).strip() or None) if data.get("installCommand") else None,
            verify_command=(str(data["verifyCommand"]).strip() or None) if data.get("verifyCommand") else None,
            writable_paths=paths,
        )


_CURRENT: contextvars.ContextVar[Optional[ProjectContext]] = contextvars.ContextVar("bug_fixer_project", default=None)


def current_project() -> ProjectContext:
    project = _CURRENT.get()
    if project is None:
        raise RuntimeError("No project in scope: fix jobs must run inside project_scope().")
    return project


@contextmanager
def project_scope(project: ProjectContext) -> Iterator[ProjectContext]:
    token = _CURRENT.set(project)
    try:
        yield project
    finally:
        _CURRENT.reset(token)


def repo_path() -> str:
    return current_project().repo_path


def github_repo() -> str:
    return current_project().github_repo


def base_branch() -> str:
    return current_project().base_branch


def repo_owner_name() -> Tuple[str, str]:
    owner, name = github_repo().split("/", 1)
    return owner, name


def writable_paths() -> Tuple[str, ...]:
    return current_project().writable_paths


def is_writable(path: str) -> bool:
    normalized = posixpath.normpath(path.replace("\\", "/").lstrip("/"))
    if normalized == "." or normalized.startswith("../") or normalized == "..":
        return False
    if normalized == ".git" or normalized.startswith(".git/") or "/node_modules/" in f"/{normalized}/":
        return False
    return any(prefix == "" or normalized.startswith(prefix) for prefix in writable_paths())


def writable_description() -> str:
    prefixes = writable_paths()
    if any(prefix == "" for prefix in prefixes):
        return "the repository (excluding .git and node_modules)"
    return " or ".join(prefixes)


def command_argv(command: Optional[str]) -> Optional[List[str]]:
    return shlex.split(command) if command else None
