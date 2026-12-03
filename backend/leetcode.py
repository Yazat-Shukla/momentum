"""LeetCode profile provider for Momentum.

Two providers, chosen by environment variable:

  MOMENTUM_LEETCODE_OFFLINE=1  -> local JSON fixture (no network at all)
  (unset)                      -> LeetCode's public GraphQL endpoint over plain HTTPS

No TLS impersonation, no proxy, no challenge solving. A single request per
call; retry count is controlled by the caller (main.py passes max_retries=1).
"""

import asyncio
import json
import os
import random
import threading
import time
from pathlib import Path
from typing import Any

import requests

GRAPHQL_URL = "https://leetcode.com/graphql/"

HEADERS = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Origin": "https://leetcode.com",
    "Referer": "https://leetcode.com/",
    "User-Agent": "Momentum/0.2 (desktop)",
}

STATS_QUERY = """
query stats($username: String!) {
  matchedUser(username: $username) {
    username
    profile { ranking }
    submitStatsGlobal { acSubmissionNum { difficulty count submissions } }
    tagProblemCounts {
      advanced { tagName problemsSolved }
      intermediate { tagName problemsSolved }
      fundamental { tagName problemsSolved }
    }
    userCalendar { streak totalActiveDays submissionCalendar }
  }
}
"""


class UserNotFound(Exception):
    """LeetCode has no such user."""


class UpstreamUnavailable(Exception):
    """The provider could not produce data right now."""


def _truthy(value: str | None) -> bool:
    return (value or "").strip().lower() in {"1", "true", "yes", "on"}


class LeetCodeClient:
    def __init__(
        self,
        min_delay: float = 2.0,
        max_retries: int = 1,
        fixtures: Path | str | None = None,
    ):
        self._min_delay = min_delay
        self._max_retries = max(1, max_retries)
        self._last_call = 0.0
        self._offline = _truthy(os.getenv("MOMENTUM_LEETCODE_OFFLINE"))
        self._fixtures = Path(
            fixtures
            or os.getenv("MOMENTUM_LEETCODE_FIXTURES")
            or Path(__file__).with_name("fixtures")
        )
        self._session = requests.Session()
        self._session.headers.update(HEADERS)
        self._network_lock = threading.Lock()

    # ---------- interface used by main.py ----------

    async def fetch_stats(self, username: str) -> dict[str, Any]:
        if self._offline:
            return await asyncio.to_thread(self._from_fixture, username)
        return await asyncio.to_thread(self._from_network, username)

    async def close(self) -> None:
        self._session.close()

    # ---------- providers ----------

    def _from_network(self, username: str) -> dict[str, Any]:
        # requests.Session is not guaranteed to be thread-safe. Serialize
        # upstream calls and the shared throttle state across worker threads.
        with self._network_lock:
            return self._from_network_locked(username)

    def _from_network_locked(self, username: str) -> dict[str, Any]:
        body = {"query": STATS_QUERY, "variables": {"username": username}}

        for attempt in range(self._max_retries):
            self._throttle()
            try:
                resp = self._session.post(GRAPHQL_URL, json=body, timeout=20)
            except requests.RequestException as exc:
                if attempt == self._max_retries - 1:
                    raise UpstreamUnavailable(f"network error: {exc}") from exc
                time.sleep(2**attempt + random.uniform(0, 1))
                continue

            if resp.status_code == 200:
                try:
                    parsed = resp.json()
                except ValueError as exc:
                    raise UpstreamUnavailable("LeetCode returned non-JSON") from exc
                if parsed.get("errors"):
                    raise UpstreamUnavailable(f"GraphQL errors: {parsed['errors']}")
                user = (parsed.get("data") or {}).get("matchedUser")
                if user is None:
                    raise UserNotFound(username)
                return user

            # 403 is Cloudflare, 429 is rate limiting, 5xx is their problem
            if resp.status_code in (403, 429) or resp.status_code >= 500:
                if attempt == self._max_retries - 1:
                    raise UpstreamUnavailable(f"HTTP {resp.status_code}")
                retry_after = resp.headers.get("Retry-After")
                delay = float(retry_after) if retry_after else 2**attempt * 2
                time.sleep(delay + random.uniform(0, 1))
                continue

            raise UpstreamUnavailable(f"HTTP {resp.status_code}")

        raise UpstreamUnavailable("retries exhausted")

    def _from_fixture(self, username: str) -> dict[str, Any]:
        path = self._fixtures / f"{username.strip().lower()}.json"
        if not path.is_file():
            raise UpstreamUnavailable(f"offline: no fixture at {path}")
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise UpstreamUnavailable(f"offline: unreadable fixture {path.name}") from exc

        # accept either a raw matchedUser object or a full {"data": {...}} envelope
        user = (data.get("data") or {}).get("matchedUser") if "data" in data else data
        if user is None:
            raise UserNotFound(username)
        return user

    # ---------- helpers ----------

    def _throttle(self) -> None:
        gap = time.monotonic() - self._last_call
        wait = self._min_delay + random.uniform(0, 0.8) - gap
        if wait > 0:
            time.sleep(wait)
        self._last_call = time.monotonic()