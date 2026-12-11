"""Fetch public problem metadata from LeetCode's GraphQL endpoint.

No authentication or browser session is used. This endpoint is undocumented and
may be unavailable on some networks (for example, if a request is blocked).
"""

import asyncio
import re
import threading
import time
from functools import lru_cache
from urllib.parse import urlparse

import requests

GRAPHQL_URL = "https://leetcode.com/graphql/"

HEADERS = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Origin": "https://leetcode.com",
    "Referer": "https://leetcode.com/",
    "User-Agent": "Momentum/0.2 (desktop)",
}

QUERY = """
query problem($slug: String!) {
  question(titleSlug: $slug) {
    questionFrontendId
    title
    titleSlug
    difficulty
    isPaidOnly
    topicTags { name slug }
  }
}
"""

SLUG_RE = re.compile(r"^[a-z0-9-]{1,120}$")
URL_RE = re.compile(r"^/problems/([a-z0-9-]+)(?:/|$)", re.IGNORECASE)
_FETCH_LOCK = threading.Lock()
_LAST_FETCH = 0.0
_MIN_FETCH_INTERVAL = 1.0


class ProblemNotFound(Exception):
    """No problem exists with the requested slug."""


class UpstreamUnavailable(Exception):
    """LeetCode could not be reached or returned an unusable response."""


def extract_slug(value: str) -> str:
    """Accept a LeetCode problem URL, a problem path, or a bare slug."""
    text = value.strip()
    if not text:
        raise ValueError("problem URL or slug is empty")

    if "://" in text:
        parsed = urlparse(text)
        if parsed.scheme not in {"http", "https"} or parsed.hostname not in {"leetcode.com", "www.leetcode.com"}:
            raise ValueError(f"not a LeetCode problem URL: {value!r}")
        match = URL_RE.match(parsed.path)
        slug = match.group(1) if match else ""
    elif text.startswith("/"):
        match = URL_RE.match(text)
        slug = match.group(1) if match else ""
    else:
        slug = text.strip("/").lower()

    if not SLUG_RE.fullmatch(slug):
        raise ValueError(f"not a LeetCode slug or problem URL: {value!r}")
    return slug


def _fetch(slug: str) -> dict:
    # Check the cache while holding the lock so concurrent misses for the same
    # slug collapse into one upstream request.
    with _FETCH_LOCK:
        return _fetch_cached(slug)


@lru_cache(maxsize=256)
def _fetch_cached(slug: str) -> dict:
    global _LAST_FETCH
    elapsed = time.monotonic() - _LAST_FETCH
    if elapsed < _MIN_FETCH_INTERVAL:
        time.sleep(_MIN_FETCH_INTERVAL - elapsed)
    _LAST_FETCH = time.monotonic()
    return _fetch_uncached(slug)


def _fetch_uncached(slug: str) -> dict:
    try:
        response = requests.post(
            GRAPHQL_URL,
            json={"query": QUERY, "variables": {"slug": slug}},
            headers=HEADERS,
            timeout=20,
        )
    except requests.RequestException as exc:
        raise UpstreamUnavailable(str(exc)) from exc

    if response.status_code != 200:
        raise UpstreamUnavailable(f"HTTP {response.status_code}")

    try:
        body = response.json()
    except ValueError as exc:
        raise UpstreamUnavailable("LeetCode returned a non-JSON response") from exc

    if body.get("errors"):
        raise UpstreamUnavailable(f"LeetCode GraphQL errors: {body['errors']}")

    question = (body.get("data") or {}).get("question")
    if question is None:
        raise ProblemNotFound(slug)

    return {
        "questionFrontendId": str(question["questionFrontendId"]),
        "title": question["title"],
        "titleSlug": question["titleSlug"],
        "difficulty": question["difficulty"],
        "topicTags": [
            {"name": tag["name"], "slug": tag["slug"]}
            for tag in question.get("topicTags") or []
        ],
        "isPaidOnly": bool(question.get("isPaidOnly")),
    }


async def fetch_problem_meta(value: str) -> dict:
    return await asyncio.to_thread(_fetch, extract_slug(value))
