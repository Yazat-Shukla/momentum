#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
APP_HOME="$HOME/.local/opt/momentum"
BIN_HOME="$HOME/.local/bin"
APPS_HOME="$HOME/.local/share/applications"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}/momentum"

die() { printf 'Momentum installer: %s\n' "$1" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "Missing required command: $1"; }

[[ "$(uname -s)" == "Linux" ]] || die "This installer is for Fedora/Linux."
need node
need npm
need cargo
need rustc
need python3
need pkg-config
need curl
need flock

if ! pkg-config --exists webkit2gtk-4.1 gtk+-3.0; then
  die 'Missing Tauri Fedora build libraries. Install them with: sudo dnf install webkit2gtk4.1-devel openssl-devel curl wget file libappindicator-gtk3-devel librsvg2-devel libxdo-devel && sudo dnf group install "c-development"'
fi

node -e '
const [major, minor] = process.versions.node.split(".").map(Number);
const supported = (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22;
if (!supported) {
  console.error("Momentum requires Node.js 20.19+ or 22.12+.");
  process.exit(1);
}
' || die "Unsupported Node.js version."

[[ -f "$ROOT/package-lock.json" ]] || die "Run this script from a complete Momentum checkout."
[[ -f "$ROOT/src-tauri/tauri.conf.json" ]] || die "Tauri configuration was not found."
[[ -f "$ROOT/backend/requirements.txt" ]] || die "Backend requirements were not found."
[[ -f "$ROOT/src-tauri/icons/128x128.png" ]] || die "The Momentum application icon was not found."

printf '\n[1/5] Installing locked Node dependencies...\n'
cd "$ROOT"
npm ci

printf '\n[2/5] Building the native Momentum release executable...\n'
npm run tauri build -- --no-bundle

SOURCE_BIN="$ROOT/src-tauri/target/release/momentum-tracker"
[[ -x "$SOURCE_BIN" ]] || die "Build finished but $SOURCE_BIN was not produced."

printf '\n[3/5] Installing app files under ~/.local/opt/momentum...\n'
install -d "$APP_HOME/bin" "$APP_HOME/backend/fixtures" "$DATA_HOME" "$HOME/.local/state/momentum"
install -m 755 "$SOURCE_BIN" "$APP_HOME/bin/momentum-tracker"
for file in main.py cache.py leetcode.py problem_meta.py requirements.txt; do
  install -m 644 "$ROOT/backend/$file" "$APP_HOME/backend/$file"
done
cp -a "$ROOT/backend/fixtures/." "$APP_HOME/backend/fixtures/"
install -m 644 "$ROOT/src-tauri/icons/128x128.png" "$APP_HOME/icon.png"

printf '\n[4/5] Preparing the private local API environment...\n'
if [[ ! -x "$APP_HOME/backend/.venv/bin/python" ]]; then
  BASE_PYTHON=""
  if [[ -x "$ROOT/backend/.venv/bin/python" ]]; then
    BASE_PYTHON="$("$ROOT/backend/.venv/bin/python" -c 'import sys; print(sys._base_executable)')"
  fi
  if [[ ! -x "$BASE_PYTHON" ]]; then
    BASE_PYTHON="$(command -v python3)"
  fi
  "$BASE_PYTHON" -m venv "$APP_HOME/backend/.venv"
fi
"$APP_HOME/backend/.venv/bin/python" -m pip install --disable-pip-version-check -r "$APP_HOME/backend/requirements.txt"

printf '\n[5/5] Registering Momentum in the GNOME application menu...\n'
install -d "$BIN_HOME" "$APPS_HOME"
install -m 755 "$ROOT/scripts/momentum-launcher.sh" "$BIN_HOME/momentum"
cat > "$APPS_HOME/momentum.desktop" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Momentum
Comment=Personal learning and LeetCode tracker
Exec=$BIN_HOME/momentum
Icon=$APP_HOME/icon.png
Terminal=false
Categories=Education;Utility;
StartupNotify=true
EOF
chmod 644 "$APPS_HOME/momentum.desktop"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS_HOME" >/dev/null 2>&1 || true
fi

printf '\nMomentum is installed. Open the GNOME app grid, search for Momentum, and launch it.\n'
printf 'App:     %s\n' "$APP_HOME"
printf 'Data:    %s\n' "$DATA_HOME"
printf 'Logs:    %s\n' "$HOME/.local/state/momentum"
printf 'Launcher: %s\n' "$BIN_HOME/momentum"
