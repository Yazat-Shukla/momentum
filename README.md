# Momentum — Learning Tracker (MVP 0.1)

A local-first desktop learning tracker focused on:

- Three unique accepted LeetCode problems per day.
- A resume-derived GenAI learning roadmap, starting at **Python Advanced**.
- Date-wise learning-session logs (Learned / Practiced / Built / Reviewed).
- A history timeline, weekly learning-time view, and JSON backup/restore.

## Current LeetCode integration boundary

The supplied profile URL (`https://leetcode.com/u/Yazat_Shukla/`) is saved as a quick link. This MVP does **not** scrape LeetCode or call its undocumented GraphQL endpoint. LeetCode's Terms of Service prohibit crawling, scraping, and spidering. Problems are logged locally after an Accepted verdict. A future sync should only be added if LeetCode provides an approved/documented method or an allowed export workflow.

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

Build a distributable package:

```bash
npm run tauri build
```

## Initial data

The GenAI roadmap is seeded from the attached internship-resume skill areas: Python, SQL basics, NumPy, Pandas, Scikit-learn, supervised/unsupervised learning, regression, classification, clustering, feature engineering/model evaluation, LLM concepts, prompt engineering, LLM APIs, RAG, FAISS/ChromaDB, FastAPI, LangChain, Argo Workflows basics, Git/GitHub, VS Code, Jupyter Notebook and Linux basics. The sequence is an editable suggested path; it is not represented as the sequence of a particular course.

Python Advanced is set to **In progress** because that is the user's stated current learning position. Other modules start as **Not started**.

## MVP limitations / next increments

- No live LeetCode sync (see policy note above); manual logging is available.
- No background scheduled reminders yet.
- No multi-device sync or cloud account.
- Study sessions are logged manually; time is not inferred from computer activity.

Suggested next release: native daily reminders, an optional user-selected import file format, a focus timer, and expanded date-range analytics.
