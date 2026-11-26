"""SQLite storage for the last manually refreshed LeetCode snapshot."""

import json
import os
import sqlite3
import time
from pathlib import Path
from typing import Any

DB_PATH = Path(
    os.getenv(
        "MOMENTUM_LEETCODE_CACHE_DB",
        str(Path(__file__).with_name("cache.db")),
    )
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS stats (
    username   TEXT PRIMARY KEY,
    payload    TEXT NOT NULL,
    fetched_at REAL NOT NULL
);
"""


def _conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH, timeout=5)
    connection.execute("PRAGMA journal_mode=WAL")
    return connection


def init() -> None:
    with _conn() as connection:
        connection.executescript(SCHEMA)


def get(username: str) -> dict[str, Any] | None:
    """Return the saved snapshot, without checking its age or making a request."""
    with _conn() as connection:
        row = connection.execute(
            "SELECT payload FROM stats WHERE username = ?",
            (username.strip().lower(),),
        ).fetchone()
    return json.loads(row[0]) if row else None


def put(username: str, payload: dict[str, Any]) -> None:
    """Insert or replace the saved snapshot."""
    with _conn() as connection:
        connection.execute(
            "INSERT INTO stats (username, payload, fetched_at) VALUES (?, ?, ?) "
            "ON CONFLICT(username) DO UPDATE SET payload = excluded.payload, "
            "fetched_at = excluded.fetched_at",
            (username.strip().lower(), json.dumps(payload), time.time()),
        )


def delete(username: str) -> bool:
    """Delete a saved snapshot; return whether a row was removed."""
    with _conn() as connection:
        cursor = connection.execute(
            "DELETE FROM stats WHERE username = ?",
            (username.strip().lower(),),
        )
        return cursor.rowcount > 0
