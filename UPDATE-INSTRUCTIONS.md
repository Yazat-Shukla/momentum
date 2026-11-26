# Momentum 0.4 — manual LeetCode snapshot refresh

This patch changes the LeetCode profile integration to user-triggered refresh.
It preserves the existing SQLite table and the rest of the Momentum app.

## Apply

1. Stop both running processes (`Ctrl+C` in the Momentum and API terminals).
2. Extract this ZIP into your existing project directory, merging folders and replacing files:

   `/home/yazat/Development/momentum-tracker-mvp-0.1/momentum-tracker`

3. Your existing `backend/leetcode.py` and `backend/requirements.txt` remain in place.
4. Restart the API in terminal 1:

   ```bash
   cd /home/yazat/Development/momentum-tracker-mvp-0.1/momentum-tracker
   npm run leetcode-api
   ```

5. Restart Momentum in terminal 2:

   ```bash
   cd /home/yazat/Development/momentum-tracker-mvp-0.1/momentum-tracker
   npm run tauri dev
   ```

## New API behavior

- `GET /api/users/{username}/stats`: reads SQLite only; returns `404 no_snapshot` if there is no saved snapshot. It never calls LeetCode.
- `GET /api/users/{username}/stats?refresh=true`: makes one explicit upstream request and saves the returned snapshot.
- A failed refresh returns `502 upstream_failed` and includes the previously saved snapshot in `detail.stale`, if one exists.
- `404 user_not_found` indicates that the upstream returned no matching user.
- `DELETE /api/users/{username}/stats`: deletes the saved snapshot.
- `lastSynced` is an ISO timestamp created when a snapshot is successfully saved.

The LeetCode page reads its local snapshot on mount. Only the Refresh now button sends `?refresh=true`. No TTL, polling, or automatic retry loop is used by the API route. The existing `backend/leetcode.py` client is reused with `max_retries=1` for one upstream attempt per click.

## Notes

- `cache.py` uses the same SQLite table and database path as the 0.3 patch; existing snapshots are retained.
- The current Tauri CSP already permits `http://127.0.0.1:8000`; the API CORS list includes Vite and Tauri local origins.
- The endpoint is undocumented. A manual click controls when the request is made but cannot guarantee LeetCode will accept it.
- If your 0.3 source used a different `backend/cache.db` location, set `MOMENTUM_LEETCODE_CACHE_DB` to that existing file before starting the API so the old snapshot remains visible.
