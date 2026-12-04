interface Props {
  open: boolean
  onClose: () => void
}

const ROWS: [string, string][] = [
  ['Ctrl/Cmd+O', 'Öffnen'],
  ['Ctrl/Cmd+S', 'Speichern'],
  ['Ctrl/Cmd+Shift+S', 'Speichern unter'],
  ['Ctrl/Cmd+P', 'Drucken'],
  ['Ctrl/Cmd+W', 'Tab schließen'],
  ['Ctrl/Cmd+Z / Shift+Z', 'Rückgängig / Wiederholen'],
  ['Ctrl/Cmd+C / V', 'Feld kopieren / einfügen'],
  ['Ctrl/Cmd+F', 'Suchen'],
  ['Ctrl/Cmd+B', 'Navigation'],
  ['Delete', 'Auswahl löschen'],
  ['Ctrl/Cmd+= / -', 'Zoom'],
]

export default function ShortcutsModal({ open, onClose }: Props) {
  if (!open) return null
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Tastenkürzel</h2>
        <div className="shortcut-grid">
          {ROWS.map(([k, v]) => (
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
