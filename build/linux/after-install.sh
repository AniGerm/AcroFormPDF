#!/bin/bash
set -euo pipefail

# Prefer path without spaces; keep legacy "AcroForm PDF" for older packages.
APP_DIR=""
for candidate in \
  "/opt/AcroFormPDF" \
  "/opt/AcroForm-PDF" \
  "/opt/acroform-pdf" \
  "/opt/AcroForm PDF"
do
  if [ -x "$candidate/acroform-pdf" ]; then
    APP_DIR="$candidate"
    break
  fi
done

if [ -n "$APP_DIR" ] && [ -e "$APP_DIR/chrome-sandbox" ]; then
  chown root:root "$APP_DIR/chrome-sandbox" || true
  chmod 4755 "$APP_DIR/chrome-sandbox" || true
fi

DESKTOP="/usr/share/applications/acroform-pdf.desktop"
if [ -n "$APP_DIR" ]; then
  cat > "$DESKTOP" <<EOF
[Desktop Entry]
Name=AcroForm PDF
GenericName=AcroForm PDF Editor
Comment=Visueller Editor für PDF-Formularfelder
Exec="${APP_DIR}/acroform-pdf" --no-sandbox %U
Icon=acroform-pdf
Terminal=false
Type=Application
Categories=Office;
Keywords=pdf;acroform;formular;t2med;
StartupWMClass=acroform-pdf
StartupNotify=true
MimeType=application/pdf;
EOF
  chmod 644 "$DESKTOP" || true
fi

# Refresh menus / icon theme so GNOME/Ubuntu show the launcher
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f /usr/share/icons/hicolor >/dev/null 2>&1 || true
fi
if command -v xdg-desktop-menu >/dev/null 2>&1; then
  xdg-desktop-menu forceupdate || true
fi

exit 0
