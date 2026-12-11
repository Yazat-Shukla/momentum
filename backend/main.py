"""Local FastAPI service for manually refreshed LeetCode profile snapshots."""

import asyncio
import json
import re
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import cache
from leetcode import LeetCodeClient, UpstreamUnavailable, UserNotFound, filter_accepted_submissions_for_day
from problem_meta import (
    ProblemNotFound as ProblemMetaNotFound,
    UpstreamUnavailable as ProblemMetaUnavailable,
    fetch_problem_meta,
)

# One upstream attempt per explicit refresh click. The client still applies a
# small minimum interval to avoid accidental rapid repeat requests.
client = LeetCodeClient(min_delay=2.0, max_retries=1)
_inflight: dict[str, asyncio.Task[dict[str, Any]]] = {}

DEFAULT_ORIGINS = [
    "http://localhost:1420",
    "http://127.0.0.1:1420",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    cache.init()
    try:
        yield
    finally:
        await client.close()


app = FastAPI(title="Momentum Stats API", version="0.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=DEFAULT_ORIGINS,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)


class Difficulty(BaseModel):
    easy: int = 0
    medium: int = 0
    hard: int = 0


class ProblemMetaRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=500)


class StatsResponse(BaseModel):
    username: str
    ranking: int = 0
    totalSolved: int = 0
    difficulty: Difficulty = Field(default_factory=Difficulty)
    streak: int = 0  # LeetCode's all-time maximum streak.
    totalActiveDays: int = 0
    submissionCalendar: dict[str, int] = Field(default_factory=dict)
    tagCounts: dict[str, int] = Field(default_factory=dict)
    # Exact local timestamp saved at refresh time, not recalculated on reads.
    lastSynced: str


def normalize(raw: dict[str, Any]) -> dict[str, Any]:
    submit_stats = (raw.get("submitStatsGlobal") or {}).get("acSubmissionNum") or []
    counts = {
        item.get("difficulty"): int(item.get("count", 0))
        for item in submit_stats
        if isinstance(item, dict)
    }

    tags: dict[str, int] = {}
    tag_groups = raw.get("tagProblemCounts") or {}
    for tier in ("fundamental", "intermediate", "advanced"):
        for tag in tag_groups.get(tier) or []:
            if not isinstance(tag, dict):
                continue
            name = tag.get("tagName")
            if name:
                tags[str(name)] = int(tag.get("problemsSolved", 0))

    profile = raw.get("profile") or {}
    calendar_value = raw.get("userCalendar") or {}
    if isinstance(calendar_value, str):
        try:
            calendar = json.loads(calendar_value)
        except ValueError:
            calendar = {}
    elif isinstance(calendar_value, dict):
        calendar = calendar_value
    else:
        calendar = {}

    submission_calendar_value = calendar.get("submissionCalendar") or {}
    if isinstance(submission_calendar_value, str):
        try:
            submission_calendar = json.loads(submission_calendar_value)
        except ValueError:
            submission_calendar = {}
    elif isinstance(submission_calendar_value, dict):
        submission_calendar = submission_calendar_value
    else:
        submission_calendar = {}

    normalized_calendar = {
        str(timestamp): int(count)
        for timestamp, count in submission_calendar.items()
        if str(timestamp).isdigit()
    }

    return {
        "username": raw.get("username") or "",
        "ranking": int(profile.get("ranking") or 0),
        "totalSolved": counts.get("All", 0),
        "difficulty": {
            "easy": counts.get("Easy", 0),
            "medium": counts.get("Medium", 0),
            "hard": counts.get("Hard", 0),
        },
        "streak": int(calendar.get("streak") or 0),
        "totalActiveDays": int(calendar.get("totalActiveDays") or 0),
        "submissionCalendar": normalized_calendar,
        "tagCounts": tags,
        "lastSynced": datetime.now().astimezone().isoformat(timespec="seconds"),
    }


def validate_username(username: str) -> str:
    value = username.strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,50}", value):
        raise HTTPException(status_code=400, detail={"code": "invalid_username"})
    return value


async def refresh_user(username: str) -> dict[str, Any]:
    """Fetch once; concurrent requests for the same user share the same task."""
    key = username.lower()
    existing = _inflight.get(key)
    if existing is not None:
        return await existing

    async def run() -> dict[str, Any]:
        raw = await client.fetch_stats(username)
        payload = normalize(raw)
        if not payload["username"]:
            raise UpstreamUnavailable("LeetCode returned an incomplete profile")
        cache.put(username, payload)
        return payload

    task = asyncio.create_task(run())
    _inflight[key] = task
    try:
        return await task
    finally:
        _inflight.pop(key, None)


async def _refresh_profile_snapshot(clean_username: str, response: Response) -> dict[str, Any]:
    snapshot = cache.get(clean_username)
    try:
        payload = await refresh_user(clean_username)
    except UserNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail={"code": "user_not_found", "message": str(exc)},
        ) from exc
    except UpstreamUnavailable as exc:
        raise HTTPException(
            status_code=502,
            detail={
                "code": "upstream_failed",
                "message": str(exc),
                "stale": snapshot,
            },
        ) from exc
    response.headers["X-Snapshot"] = "fresh"
    return payload


@app.get("/api/users/{username}/stats", response_model=StatsResponse)
async def get_stats(
    username: str,
    response: Response,
    refresh: bool = Query(False, deprecated=True),
):
    clean_username = validate_username(username)
    if refresh:
        # Backward compatibility for older desktop builds. New builds use POST /refresh.
        return await _refresh_profile_snapshot(clean_username, response)

    snapshot = cache.get(clean_username)
    if snapshot is None:
        raise HTTPException(status_code=404, detail={"code": "no_snapshot"})
    response.headers["X-Snapshot"] = "cached"
    return snapshot


@app.post("/api/users/{username}/stats/refresh", response_model=StatsResponse)
async def refresh_stats(username: str, response: Response):
    """Explicit user-triggered profile refresh; opening the page remains read-only."""
    return await _refresh_profile_snapshot(validate_username(username), response)


@app.post("/api/users/{username}/submissions/recent")
async def recent_accepted_submissions(username: str):
    """Fetch the public recent accepted-submission feed after an explicit user action."""
    clean_username = validate_username(username)
    try:
        submissions = await client.fetch_recent_accepted(clean_username, limit=20)
    except UserNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail={"code": "user_not_found", "message": str(exc)},
        ) from exc
    except UpstreamUnavailable as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "upstream_failed", "message": str(exc)},
        ) from exc

    return {
        "username": clean_username,
        "submissions": submissions,
        "limit": 20,
        "limitReached": len(submissions) >= 20,
    }


@app.post("/api/users/{username}/submissions/daily")
async def daily_accepted_submissions(
    username: str,
    day: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$"),
    timezone: str = Query("UTC", min_length=1, max_length=80),
):
    """Return recent accepted submissions for one local day, in the user's timezone."""
    clean_username = validate_username(username)
    try:
        recent = await client.fetch_recent_accepted(clean_username, limit=20)
        submissions = filter_accepted_submissions_for_day(recent, day, timezone)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"code": "invalid_day_or_timezone", "message": str(exc)},
        ) from exc
    except UserNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail={"code": "user_not_found", "message": str(exc)},
        ) from exc
    except UpstreamUnavailable as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "upstream_failed", "message": str(exc)},
        ) from exc

    return {
        "username": clean_username,
        "day": day,
        "timezone": timezone,
        "submissions": submissions,
        "recentSubmissions": recent,
        "fetchedCount": len(recent),
        "limit": 20,
        "limitReached": len(recent) >= 20,
    }


@app.delete("/api/users/{username}/stats", status_code=204)
async def clear_snapshot(username: str):
    clean_username = validate_username(username)
    if not cache.delete(clean_username):
        raise HTTPException(status_code=404, detail={"code": "no_snapshot"})
    return Response(status_code=204)



@app.post("/api/problems/meta")
async def get_problem_meta(request: ProblemMetaRequest):
    """Fetch problem metadata only after an explicit Find Details action."""
    try:
        return await fetch_problem_meta(request.url)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"code": "bad_slug", "message": str(exc)},
        ) from exc
    except ProblemMetaNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail={"code": "problem_not_found", "message": str(exc)},
        ) from exc
    except ProblemMetaUnavailable as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "upstream_failed", "message": str(exc)},
        ) from exc

@app.get("/health")
async def health():
    return {"status": "ok"}
