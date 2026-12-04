#!/usr/bin/env bash
# AcroForm PDF — Fire-and-forget Installation (Ubuntu/Linux)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

RED=$'\033[31m'
GRN=$'\033[32m'
YLW=$'\033[33m'
BLU=$'\033[34m'
NC=$'\033[0m'

ok()   { echo "${GRN}✓${NC} $*"; }
warn() { echo "${YLW}!${NC} $*"; }
err()  { echo "${RED}✗${NC} $*" >&2; }
info() { echo "${BLU}→${NC} $*"; }

NEED_NODE_MAJOR=20
SKIP_LAUNCH=0

for arg in "$@"; do
  case "$arg" in
    --no-launch) SKIP_LAUNCH=1 ;;
    -h|--help)
      cat <<EOF
Usage: ./scripts/install.sh [--no-launch]
EOF
      exit 0
      ;;
    *) err "Unbekanntes Argument: $arg"; exit 1 ;;
  esac
done

echo "=== AcroForm PDF — Installation ==="

if [[ "$(uname -s)" != Linux ]]; then
  err "Für Ubuntu/Linux. Unter Windows: .\\scripts\\install.ps1"
  exit 1
fi

SUDO=""
if [[ "$(id -u)" -ne 0 ]]; then
  command -v sudo >/dev/null 2>&1 && SUDO="sudo" || { err "sudo fehlt"; exit 1; }
fi
run_root() { if [[ -n "$SUDO" ]]; then $SUDO "$@"; else "$@"; fi; }

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  local major
  major="$(node -v | sed 's/^v//' | cut -d. -f1)"
  [[ "$major" -ge "$NEED_NODE_MAJOR" ]]
}

if ! node_ok; then
  info "Installiere Node.js 22…"
  curl -fsSL https://deb.nodesource.com/setup_22.x | run_root -E bash -
  run_root apt-get install -y nodejs
fi
ok "Node.js $(node -v)"

run_root apt-get update -y >/dev/null 2>&1 || true
run_root apt-get install -y libgtk-3-0 libnotify4 libnss3 libxss1 libxtst6 \
  xdg-utils libatspi2.0-0 libsecret-1-0 libgbm1 libdrm2 libfuse2 \
  libasound2t64 2>/dev/null || \
run_root apt-get install -y libgtk-3-0 libnotify4 libnss3 libxss1 libxtst6 \
  xdg-utils libatspi2.0-0 libsecret-1-0 libgbm1 libdrm2 libfuse2 libasound2 || true

info "npm install…"
npm install
info "Baue Linux-Pakete…"
npm run dist:linux

DEB="$(ls -1t release/*.deb 2>/dev/null | head -n1 || true)"
APPIMAGE="$(ls -1t release/*.AppImage 2>/dev/null | head -n1 || true)"
[[ -n "$DEB" ]] || { err "Keine .deb gefunden"; exit 1; }

info "Installiere $(basename "$DEB")…"
run_root apt-get install -y "./$DEB" || run_root dpkg -i "./$DEB"
run_root apt-get install -f -y >/dev/null 2>&1 || true

bash "$ROOT/build/linux/after-install.sh" || true

if [[ -n "$APPIMAGE" ]]; then
  mkdir -p "$HOME/Applications"
  cp -f "$APPIMAGE" "$HOME/Applications/"
  chmod +x "$HOME/Applications/$(basename "$APPIMAGE")"
  ok "AppImage: ~/Applications/$(basename "$APPIMAGE")"
fi

ok "Installation abgeschlossen — „AcroForm PDF“ im Anwendungsmenü"

if [[ "$SKIP_LAUNCH" -eq 0 ]] && command -v acroform-pdf >/dev/null 2>&1; then
  acroform-pdf --no-sandbox >/dev/null 2>&1 &
fi
