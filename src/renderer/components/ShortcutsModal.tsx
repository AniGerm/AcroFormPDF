interface Props {
  open: boolean
  onClose: () => void
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl/Cmd+O', 'Öffnen'],
  ['Ctrl/Cmd+S', 'Speichern (Dialog: PDF / Meta-Ordner / ZIP)'],
  ['Ctrl/Cmd+Shift+S', 'Speichern unter'],
  ['Ctrl/Cmd+P', 'Drucken'],
  ['Ctrl/Cmd+W', 'Tab schließen'],
  ['Ctrl/Cmd+Z / Shift+Z', 'Rückgängig / Wiederholen'],
  ['Ctrl/Cmd+C / V', 'Feld kopieren / einfügen (gleiche Größe & Schrift)'],
  ['Ctrl/Cmd+D', 'Feld duplizieren'],
  ['Ctrl/Cmd+Shift+A', 'Formular analysieren (Textfelder für leere Zellen vorschlagen)'],
  ['Ctrl/Cmd+F', 'Suchen'],
  ['Ctrl/Cmd+B', 'Seitenvorschau ein-/ausfahren'],
  ['Esc', 'Zeichenwerkzeug beenden und Mausmodus'],
  ['Eigenschaften-Button', 'Rechte Leiste im Befüllen-Modus bei Bedarf öffnen'],
  ['Pfeiltasten', 'Markiertes Feld 1 pt verschieben'],
  ['Shift+Pfeiltasten', 'Markiertes Feld um Rastergröße verschieben'],
  ['Enter / Shift+Enter', 'Nächster / vorheriger Suchtreffer'],
  ['Delete / Backspace', 'Auswahl löschen (auch im Favoriten-Tab)'],
  ['Rechtsklick', 'Kontextmenü: Eigenschaften, Kopieren, Duplizieren, Einfügen, Löschen'],
  ['Feld auf Tabelle zeichnen', 'Fängt an Zellhintergründen / Linien (mit Innenabstand)'],
  ['Analyse-Button', 'Schlägt Textfelder für erkannte Tabellenzellen vor'],
  ['Ctrl/Cmd+= / -', 'Zoom'],
  ['Hilfe → Befüllen-Demo', 'Öffnet ein Testformular zum Üben von Befüllen'],
]

const CALC_OPS: [string, string][] = [
  ['SUM', 'Summe aller Quellfelder'],
  ['AVG', 'Mittelwert der Quellfelder'],
  ['PRD', 'Produkt (Multiplikation) aller Quellfelder'],
  ['MIN', 'Kleinster Wert'],
  ['MAX', 'Größter Wert'],
  ['SUB', 'Erstes Quellfeld minus die übrigen (a − b − c …)'],
]

export default function ShortcutsModal({ open, onClose }: Props) {
  if (!open) return null
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Hilfe</h2>

        <h3 className="panel-title">Tastenkürzel</h3>
        <div className="shortcut-grid">
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} className="shortcut-row">
              <kbd>{k}</kbd>
              <span>{v}</span>
            </div>
          ))}
        </div>

        <h3 className="panel-title" style={{ marginTop: 18 }}>
          Berechnungen
        </h3>
        <p className="muted" style={{ marginBottom: 10 }}>
          Ein Textfeld als Ziel wählen → unter „Berechnung“ eine Operation setzen und die
          Quellfelder anhaken. Die Vorschau aktualisiert sich mit „Berechnungen“; beim Speichern
          wird eine AcroForm-Aktion (<code>AFSimple_Calculate</code>) geschrieben. Quellwerte
          müssen Zahlen sein.
        </p>
        <div className="shortcut-grid">
          {CALC_OPS.map(([k, v]) => (
            <div key={k} className="shortcut-row">
              <kbd>{k}</kbd>
              <span>{v}</span>
            </div>
          ))}
        </div>

        <div className="btn-row" style={{ marginTop: 16 }}>
          <button type="button" className="btn primary" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </div>
  )
}
