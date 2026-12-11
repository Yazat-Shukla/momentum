#!/usr/bin/env bash
set -Eeuo pipefail

APP_HOME="$HOME/.local/opt/momentum"
LAUNCHER="$HOME/.local/bin/momentum"
DESKTOP="$HOME/.local/share/applications/momentum.desktop"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}/momentum"
STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}/momentum"

rm -f "$DESKTOP" "$LAUNCHER"
rm -rf "$APP_HOME"

if [[ "${1:-}" == "--remove-data" ]]; then
  rm -rf "$DATA_HOME" "$STATE_HOME"
  printf 'Momentum removed, including its local API snapshot and logs.\n'
else
  printf 'Momentum application removed. Local data and logs were preserved.\n'
  printf 'To remove those too, run: bash scripts/uninstall-fedora.sh --remove-data\n'
fi

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
fi
