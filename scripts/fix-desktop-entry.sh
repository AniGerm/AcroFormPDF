#!/usr/bin/env bash
# Assert .desktop Exec path is valid (no broken space injection).
set -euo pipefail
f="${1:-/usr/share/applications/acroform-pdf.desktop}"
[[ -f "$f" ]] || { echo "missing $f"; exit 1; }
exec_line="$(grep -E '^Exec=' "$f" | head -1)"
echo "Exec: $exec_line"
if echo "$exec_line" | grep -qE 'AcroForm --no-sandbox'; then
  echo "FAIL: broken Exec (space in install path mangled)"
  exit 1
fi
# Support Exec="/path with spaces/bin" args  OR  Exec=/path/bin args
if [[ "$exec_line" =~ ^Exec=\"([^\"]+)\" ]]; then
  bin="${BASH_REMATCH[1]}"
else
  bin="$(echo "$exec_line" | sed -E 's/^Exec=//; s/ .*//')"
fi
[[ -x "$bin" ]] || { echo "FAIL: binary not executable: $bin"; exit 1; }
echo "OK: $bin"
command -v desktop-file-validate >/dev/null && desktop-file-validate "$f" || true
