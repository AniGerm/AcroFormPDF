# AcroForm PDF

Desktop-Editor für PDF-Formulare (AcroForm) — Felder platzieren und taggen (z. B. für **T2med**), befüllen, annotieren und Dokumente bearbeiten. **Ohne Cloud, ohne OCR, ohne KI.**

Aktuell: **v0.4.38** · [Releases](https://github.com/AniGerm/AcroFormPDF/releases)

## Installation

- **Linux:** `.deb` oder `.AppImage` aus den [Releases](https://github.com/AniGerm/AcroFormPDF/releases)
- **Windows:** `AcroForm-PDF-Setup-….exe` installieren (Startmenü, Deinstallation, „Öffnen mit“ für PDFs). Optional: `AcroForm-PDF-Portable-….exe`
- Optional: In-App-Update-Check gegen GitHub Releases

## Funktionen

### Dokumente & Oberfläche

- Mehrere Dokumente in Tabs; Zuletzt geöffnete PDFs
- Undo/Redo; Felder kopieren, einfügen, duplizieren
- Navigation: Thumbnails, Lesezeichen, Textsuche; linke und rechte Leiste einklappbar und in der Breite ziehbar
- Mausmodus zum Auswählen/Verschieben; nach dem Anlegen eines Feldes zurück zur Maus
- Scharfe PDF-Vorschau auf HiDPI-/Windows-Skalierung
- Zoom (Breite / ganze Seite), Ansichtsdrehung, Raster + Fanglinien, Dark Mode
- Maximiertes Fenster mit Menüleiste (Linux/GNOME)
- Schließen mit Speichern / Verwerfen / Abbrechen bei ungesicherten Änderungen
- PDFs aus dem Dateimanager öffnen (Dateizuordnung / Kommandozeile)
- Verschlüsselte PDFs (Standard, oft ohne Passwort) öffnen und unverschlüsselt speichern

### Formularfelder

- Typen: Text, Dropdown, Listbox, Checkbox, Radio, Button, Signatur
- Pflicht, Schreibschutz, Tooltip, Tab-Reihenfolge, Formate (Zahl/Datum/Prozent)
- Mehrzeilig, Schriftart/-größe, Ausrichtung; Rich-Text im Editor (plain `value` für AcroForm/T2)
- Berechnungen (SUM, AVG, PRD, MIN, MAX, SUB) aus anderen Textfeldern
- Button-Aktionen: Drucken, Speichern (in-app), Zurücksetzen, Berechnung
- Feldnamen-Hinweise im Editor (optional; erscheinen nicht im gespeicherten PDF)
- Auto-Benennung aus bekannten T2-Platzhaltern

### Formular-Analyse

- Zellen/Unterstriche auf **allen Seiten** erkennen und als Feldvorschläge anbieten
- Checkbox-Erkennung inkl. gestrichelter/kurzstrichiger Quadrate; angelegte Checkboxen übernehmen die Größe des gedruckten Kastens
- Tabellen-Zellen-Snap beim Platzieren

### T2med

- Durchsuchbarer Platzhalter-Katalog (Favoriten + T2-Katalog) mit Fuzzy-Vorschlägen
- Export als `_meta.json` im T2-Format: `{ "mapping": [{ feldname, platzhalter, alternativbezeichnung }] }`
- Speichern: nur PDF · Paketordner (`Formular/Formular.pdf` + `Formular_meta.json`) · T2-ZIP
- Konfigurierbare Meta-Endung (Standard `_meta.json`)
- Diagnose-Slots: pro ICD-Feld eigener Schlüssel `schluessel=01`…`04` (T2 fragt nacheinander ab)
- Platzhalter-Format für ICD-Felder: `format=ICD10` (Klartext kommt aus dem App-Katalog)

### ICD-10-GM & Klartext

- Bundled **ICD-10-GM**-Vollkatalog (~16 900 Codes inkl. Untercodes), editierbar in den Einstellungen
- Eigene Codes / umbenannte Klarnamen lokal in den App-Daten (Overrides)
- ICD-Feld ↔ Klartext-Feld verknüpfen; automatische Auflösung beim Öffnen, Value-Change, Import und manuell
- Slot-Filter: wenn T2 in Slot 01 alle Codes schreibt, behält die App den ersten Code
- Auto-Verknüpfung typischer Reha-Felder (`Diagnosen` ↔ `Diagnosen 5` …)
- Klartext-Links in `*_acroform.json` (nicht in der T2-`_meta.json`)

### Befüllen & Datenaustausch

- Ausfüllen im Editor; Demo-Formular
- FDF / XFDF Import & Export; JSON / CSV
- Favoriten-Bibliothek (Import/Export)

### Annotationen

- Markieren, Unter-/Durchstreichen, Notiz (Box/Fahne), Textbox, Stift, Rechteck, Ellipse, Pfeil, Stempel, Schwärzung (visuell)

### Dokumentbearbeitung & Ausgabe

- Seiten einfügen, löschen, drehen; PDFs mergen; Seiten extrahieren
- Kopf-/Fußzeile, Wasserzeichen; Flatten; PDF/A-light-Export
- Drucken, Bild-Export (PNG/JPEG), E-Mail-Anhang (plattformabhängig)

## Grenzen (bewusst)

- Keine Cloud-Sync / Collaboration
- Kein OCR / Scan-Workflow
- Keine Zertifikats-/PKI-Verwaltung (Signatur = Feld + Darstellungstext)
- Schwärzung und PDF/A sind praxis-tauglich, nicht forensisch/zertifiziert
- Klartext-Verknüpfungen sind App-seitig (`_acroform.json` / Session); T2 füllt nur die ICD-Codes
- Bereits mit älteren Versionen gemischt gespeicherte verschlüsselte PDFs können beschädigt bleiben; Original erneut öffnen

## Entwicklung

```bash
npm install
npm run dev
npm test
npm run preflight   # typecheck + tests + desktop-check + build
npm run build:icd   # ICD-10-GM-Seed neu aus Quellen erzeugen (optional)
```

## Release

Tag `vX.Y.Z` (= `package.json`-Version) → GitHub Actions baut Linux (`.deb` / `.AppImage`) und Windows (`.exe`).

## Lizenz

MIT
