# AcroForm PDF

Desktop-Editor für PDF-Formulare (AcroForm) — Felder taggen (z. B. für T2med), befüllen, annotieren und Dokumente bearbeiten. **Ohne Cloud, ohne OCR, ohne KI.**

## Funktionen (v0.3)

- Mehrere Dokumente (Tabs), Undo/Redo, Kopieren/Einfügen von Feldern
- Navigation: Thumbnails, Lesezeichen, Textsuche
- Zoom: Breite / ganze Seite, Ansichtsdrehung, Raster-Snap, Dark Mode
- Felder: Text, Dropdown, Listbox, Checkbox, Radio, Button, Signatur
- Pflicht/Readonly/Tooltip, Tab-Reihenfolge, Formate, Berechnungen
- Befüllen im Editor; FDF/XFDF Import/Export; JSON/CSV
- Annotationen: Markieren, Unter-/Durchstreichen, Notiz, Textbox, Stift, Formen, Stempel, Schwärzung (visuell)
- Seiten: einfügen, löschen, drehen; PDFs mergen; Seiten extrahieren
- Kopf-/Fußzeile, Wasserzeichen; Flatten; PDF/A-light Export
- Drucken, Bild-Export (PNG/JPEG), E-Mail-Anhang (plattformabhängig)
- Favoriten-Bibliothek; GitHub-Update-Check; Windows `.exe` + Linux `.deb`

## Grenzen (bewusst)

- Keine Cloud-Sync / Collaboration
- Kein OCR / Scan-Workflow
- Keine Zertifikats-/PKI-Verwaltung (Signatur = Feld + Darstellungstext)
- Schwärzung und PDF/A sind praxis‑tauglich, nicht forensisch/zertifiziert

## Entwicklung

```bash
npm install
npm run dev
npm run preflight   # typecheck + build
```

## Release

Tag `vX.Y.Z` (= `package.json` Version) → GitHub Actions baut Installer.

## Lizenz

MIT
