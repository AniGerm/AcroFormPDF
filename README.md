# AcroForm PDF

Visueller Desktop-Editor zum Öffnen von PDFs und Platzieren von **AcroForm**-Feldern (Text, Dropdown, Checkbox, Radio, Signatur). Felder erhalten freie **Tags/Feldnamen** für die spätere automatische Befüllung z. B. mit **T2med**.

## Funktionen

- PDF öffnen, zoomen, blättern
- Dateimenü: Speichern, Speichern unter, Drucken, Export
- Felder zeichnen, verschieben, skalieren (Text, Dropdown, Checkbox, Radio, Signatur)
- Felder direkt im Editor befüllen (Werkzeug „Befüllen“ / Doppelklick)
- Markierungen (Highlighter) und Notizen
- Tag, Schriftart/-größe, Ausrichtung, Mehrzeilig, Dropdown-Optionen
- Favoriten-Bibliothek (über Formulare hinweg, JSON Import/Export)
- Felder als JSON/CSV exportieren
- Einfache Feldberechnungen (`SUM`, `AVG`, …)
- Speichern als gültiges AcroForm-PDF
- In-App-Update-Check gegen GitHub Releases
- Installer: Windows `.exe` (NSIS) und Linux `.deb`

## Entwicklung

```bash
npm install
npm run dev
```

## Build

```bash
npm run dist:linux   # .deb + AppImage → release/
npm run dist:win     # NSIS Setup → release/
```

Release: Git-Tag `vX.Y.Z` (muss `package.json` Version entsprechen) → GitHub Actions baut und veröffentlicht Assets.

## Praxis-Workflow

1. Formular-PDF öffnen  
2. Felder platzieren und Tags setzen (gleiche Namen wie in T2med)  
3. Speichern  
4. In T2med / anderer Software per Feldname befüllen  

## Lizenz

MIT
