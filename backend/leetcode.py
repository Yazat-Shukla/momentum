"""LeetCode profile provider for Momentum.

Two providers, chosen by environment variable:

  MOMENTUM_LEETCODE_OFFLINE=1  -> local JSON fixture (no network at all)
  (unset)                      -> LeetCode's public GraphQL endpoint over plain HTTPS

No TLS impersonation, no proxy, no challenge solving. A single request per
call; retry count is controlled by the caller (main.py passes max_retries=1).
"""

import asyncio
from datetime import date, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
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

RECENT_ACCEPTED_QUERY = """
query recentAcSubmissions($username: String!, $limit: Int!) {
  matchedUser(username: $username) { username }
  recentAcSubmissionList(username: $username, limit: $limit) {
    id
    title
    titleSlug
    timestamp
  }
}
"""



class UserNotFound(Exception):
    """LeetCode has no such user."""


class UpstreamUnavailable(Exception):
    """The provider could not produce data right now."""


def _truthy(value: str | None) -> bool:
    return (value or "").strip().lower() in {"1", "true", "yes", "on"}


def filter_accepted_submissions_for_day(
    rows: list[dict[str, Any]],
    day: str,
    timezone_name: str,
) -> list[dict[str, Any]]:
    """Filter accepted submission timestamps by a validated local calendar day."""
    try:
        target_day = date.fromisoformat(day)
    except (TypeError, ValueError) as exc:
        raise ValueError("date must use YYYY-MM-DD format") from exc
    try:
        timezone = ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError("timezone must be a valid IANA timezone name") from exc

    matched = []
    for row in normalize_recent_accepted_submissions(rows):
        submitted_day = datetime.fromtimestamp(row["timestamp"], tz=timezone).date()
        if submitted_day == target_day:
            matched.append(row)
    return matched


def normalize_recent_accepted_submissions(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Validate public recent-accepted rows and normalize timestamps to Unix seconds."""
    normalized: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        title = row.get("title")
        slug = row.get("titleSlug")
        try:
            timestamp = int(str(row.get("timestamp", "")))
        except (TypeError, ValueError):
            continue
        if (
            not isinstance(title, str) or not title.strip()
            or not isinstance(slug, str)
            or not slug
            or len(slug) > 120
            or any(not (char.isalnum() or char == "-") for char in slug)
            or timestamp <= 0
        ):
            continue
        normalized.append({
            "id": str(row.get("id") or ""),
            "title": title.strip(),
            "titleSlug": slug.lower(),
            "timestamp": timestamp,
        })
    normalized.sort(key=lambda item: item["timestamp"], reverse=True)
    return normalized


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

    async def fetch_recent_accepted(self, username: str, limit: int = 20) -> list[dict[str, Any]]:
        """Return the latest public accepted submissions (LeetCode currently caps this feed at 20)."""
        safe_limit = max(1, min(20, int(limit)))
        if self._offline:
            return await asyncio.to_thread(self._recent_from_fixture, username, safe_limit)
        return await asyncio.to_thread(self._recent_from_network, username, safe_limit)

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

    def _recent_from_network(self, username: str, limit: int) -> list[dict[str, Any]]:
        with self._network_lock:
            self._throttle()
            try:
                resp = self._session.post(
                    GRAPHQL_URL,
                    json={
                        "query": RECENT_ACCEPTED_QUERY,
                        "variables": {"username": username, "limit": limit},
                    },
                    timeout=20,
                )
            except requests.RequestException as exc:
                raise UpstreamUnavailable(f"network error: {exc}") from exc

            if resp.status_code != 200:
                raise UpstreamUnavailable(f"HTTP {resp.status_code}")
            try:
                parsed = resp.json()
            except ValueError as exc:
                raise UpstreamUnavailable("LeetCode returned non-JSON") from exc

            data = parsed.get("data") or {}
            if data.get("matchedUser") is None:
                raise UserNotFound(username)
            if parsed.get("errors"):
                raise UpstreamUnavailable(f"GraphQL errors: {parsed['errors']}")
            submissions = data.get("recentAcSubmissionList")
            if not isinstance(submissions, list):
                raise UpstreamUnavailable("LeetCode returned an invalid recent-submissions response")
            return normalize_recent_accepted_submissions(submissions)[:limit]

    def _recent_from_fixture(self, username: str, limit: int) -> list[dict[str, Any]]:
        user = self._from_fixture(username)
        submissions = user.get("recentAcSubmissionList") or []
        if not isinstance(submissions, list):
            raise UpstreamUnavailable("offline: recentAcSubmissionList must be an array")
        return normalize_recent_accepted_submissions(submissions)[:limit]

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