#!/bin/bash
set -e
# Chromium needs SUID chrome-sandbox on some Ubuntu setups
for candidate in \
  "/opt/AcroForm PDF/chrome-sandbox" \
  "/opt/acroform-pdf/chrome-sandbox" \
  "/opt/AcroForm-PDF/chrome-sandbox"
do
  if [ -e "$candidate" ]; then
    chown root:root "$candidate" || true
    chmod 4755 "$candidate" || true
  fi
done

# Ensure menu launches pass --no-sandbox where needed
for desktop in /usr/share/applications/acroform-pdf.desktop /usr/share/applications/*acroform*.desktop; do
  [ -f "$desktop" ] || continue
  if grep -q '^Exec=' "$desktop" && ! grep -q -- '--no-sandbox' "$desktop"; then
    sed -i -E 's|^Exec=([^ ]+)( .*)?$|Exec=\1 --no-sandbox\2|' "$desktop" || true
  fi
done

exit 0
