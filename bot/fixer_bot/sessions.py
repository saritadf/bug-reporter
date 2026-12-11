import json
import os
from typing import Any, Dict, Optional


class SessionStore:
    def __init__(self, path: str):
        self.path = path
        self._sessions: Dict[str, Dict[str, Any]] = self._load()

    def _load(self) -> Dict[str, Dict[str, Any]]:
        if not os.path.exists(self.path):
            return {}
        try:
            with open(self.path, "r", encoding="utf-8") as f:
                data = json.load(f)
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def _persist(self) -> None:
        parent = os.path.dirname(self.path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(self.path, "w", encoding="utf-8") as f:
            json.dump(self._sessions, f, ensure_ascii=True, indent=2)

    def get(self, thread_ts: str) -> Optional[Dict[str, Any]]:
        return self._sessions.get(thread_ts)

    def set(self, thread_ts: str, payload: Dict[str, Any]) -> None:
        self._sessions[thread_ts] = payload
        self._persist()

    def clear(self, thread_ts: str) -> None:
        if thread_ts in self._sessions:
            self._sessions.pop(thread_ts, None)
            self._persist()

