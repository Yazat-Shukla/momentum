# Momentum — Learning Tracker (MVP 0.1)

A local-first desktop learning tracker focused on:

- A configurable daily target for accepted DSA problems; attempted and non-DSA entries are tracked separately.
- LeetCode metadata lookup (single and bulk), editable problem records, topic tags, language, category and solved/attempted status.
- A paginated, searchable problem history with category filters and configurable page sizes.
- User-triggered selected-day accepted-submission sync, timezone-aware daily DSA counting, and idempotent updates of existing problem dates.
- A resume-derived GenAI learning roadmap with editable subtopics, progress and last-studied dates.
- Date-wise learning-session logs (Learned / Practiced / Built / Reviewed), with edit support.
- Chronological daily timelines, weekly/monthly DSA analytics, and versioned JSON backup/restore.

## Current LeetCode integration boundary

Momentum uses user-triggered requests to LeetCode's undocumented public GraphQL endpoint, using plain `requests` without browser cookies or authentication. The profile snapshot is fetched only when the user presses **Refresh now**, and problem metadata is fetched only after the user presses **Find details** or **Fetch missing details**. The LeetCode tracker can also sync accepted submissions for a selected local date from LeetCode's recent accepted-submission feed. This public feed is limited to the latest 20 accepted submissions; older history is not paginated by this integration. Each synced item is enriched with question metadata before it is saved. The endpoint is undocumented, may be blocked or changed, and is not guaranteed to remain available. Problem metadata responses are cached in the local API process to avoid duplicate requests; profile snapshots are stored locally and are refreshed only by explicit user action. Failures are surfaced in the UI; existing saved snapshots and manually logged entries are preserved. Daily Accepted-solve history remains local to Momentum. The local API uses POST for actions that refresh or fetch upstream data.

## Requirements

- Node.js 20.19+ or 22.12+
- Rust stable toolchain (Tauri SQL plugin currently requires Rust 1.90+) and Cargo
- Tauri v2 system prerequisites for your OS

For Fedora / Fedora-based Linux, install the Tauri system dependencies first:

```bash
sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file \
  libappindicator-gtk3-devel librsvg2-devel libxdo-devel
sudo dnf group install "c-development"
```

Then install Rust with rustup (see the official Rust instructions) and verify `rustc --version` and `cargo --version`. For Windows, install Visual Studio Build Tools with the **Desktop development with C++** workload; WebView2 is included on supported modern Windows versions.

Official setup references:
- https://v2.tauri.app/start/prerequisites/
- https://v2.tauri.app/plugin/sql/

## Run as a browser preview

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (normally `http://127.0.0.1:1420`). Browser preview data is saved in localStorage on that browser profile.

## Run as a desktop app

After installing Rust and the Tauri prerequisites for Windows or Fedora/Linux:

```bash
npm install
npm run tauri dev
```

The Tauri build stores the app database in the app data directory as `momentum.db` using SQLite. The frontend uses the same interface in browser preview mode and desktop mode.

### One-click local install on Fedora

From the repository root, run:

```bash
bash scripts/install-fedora.sh
```

The installer:
- Builds the release Tauri executable without creating a system package.
- Installs the executable under `~/.local/opt/momentum`.
- Creates a dedicated Python virtual environment for the local FastAPI service and installs `backend/requirements.txt`.
- Installs a launcher at `~/.local/bin/momentum` and a GNOME application entry at `~/.local/share/applications/momentum.desktop`.

After installation, open the GNOME app grid, search for **Momentum**, and launch it. The launcher starts the API on `127.0.0.1:8000`, waits for its health endpoint, then opens the desktop app. The API is stopped when the app closes if this launcher started it. A lock prevents duplicate launches.

The app's LeetCode API snapshot is stored under `~/.local/share/momentum`; runtime logs are under `~/.local/state/momentum`. The Tauri SQLite database remains in Tauri's application data directory. Opening Momentum does not automatically refresh LeetCode; use the in-app refresh button. The local API binds only to loopback.

To update the installed app after pulling new source changes, run the installer again:

```bash
bash scripts/install-fedora.sh
```

Uninstall the app while preserving local data:

```bash
bash scripts/uninstall-fedora.sh
```

To also remove the local API snapshot and logs:

```bash
bash scripts/uninstall-fedora.sh --remove-data
```

Build a distributable package instead of a per-user desktop install:

```bash
npm run tauri build
```

## Initial data

The GenAI roadmap is seeded from the attached internship-resume skill areas: Python, SQL basics, NumPy, Pandas, Scikit-learn, supervised/unsupervised learning, regression, classification, clustering, feature engineering/model evaluation, LLM concepts, prompt engineering, LLM APIs, RAG, FAISS/ChromaDB, FastAPI, LangChain, Argo Workflows basics, Git/GitHub, VS Code, Jupyter Notebook and Linux basics. The sequence is an editable suggested path; it is not represented as the sequence of a particular course.

Python Advanced is set to **In progress** because that is the user's stated current learning position. Other modules start as **Not started**.

## Validation and regression checks

Install the backend requirements, then run:

```bash
npm ci
npm run build
npm run test
```

The backend regression suite uses Python's standard-library `unittest` runner. GitHub Actions runs the frontend build and backend suite for branch pushes and pull requests.

## Data integrity

- Existing SQLite databases are upgraded in place; existing problems remain solved DSA records unless edited.
- Versioned backup files include a schema version and export timestamp.
- Import validates the complete backup and previews problem/category counts before touching current records. A recovery copy must be saved first; incoming rows are staged and applied through a single SQLite trigger statement, then read back to verify record counts and IDs before success is reported.
- Problem and learning-session edits preserve their original creation timestamps; the timeline sorts both record types chronologically.
- LeetCode profile and problem metadata are optional integrations. Local learning records remain usable when LeetCode is unavailable.

## Current limitations

- LeetCode uses an undocumented public GraphQL endpoint. It can break or reject requests; Momentum does not attempt to bypass access controls.
- Recent accepted-submission sync is limited to LeetCode's latest 20 accepted submissions. Use the selected-day sync soon after solving; older history must be imported separately.
- Question metadata does not include the programming language used for a submission; language stays blank unless supplied manually.
- No multi-device sync or cloud account.
- Study sessions are logged manually; time is not inferred from computer activity.
- There are no background reminders or automatic cross-device backups yet. Export a backup periodically and keep it somewhere outside the laptop.
