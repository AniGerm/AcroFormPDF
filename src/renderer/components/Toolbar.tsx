import type { ToolMode } from '../../shared/types'

interface Props {
  fileName: string | null
  dirty: boolean
  tool: ToolMode
  zoom: number
  canSave: boolean
  onOpen: () => void
  onSave: () => void
  onSaveAs: () => void
  onPrint: () => void
  onTool: (tool: ToolMode) => void
  onZoom: (zoom: number) => void
  onSettings: () => void
  onExportJson: () => void
  onExportCsv: () => void
}

const TOOLS: { id: ToolMode; label: string; title: string }[] = [
  { id: 'select', label: 'Auswahl', title: 'Auswählen / verschieben' },
  { id: 'fill', label: 'Befüllen', title: 'In Felder tippen / anklicken' },
  { id: 'text', label: 'Text', title: 'Textfeld platzieren' },
  { id: 'dropdown', label: 'Liste', title: 'Dropdown platzieren' },
  { id: 'checkbox', label: 'Check', title: 'Checkbox platzieren' },
  { id: 'radio', label: 'Radio', title: 'Radio-Button platzieren' },
  { id: 'signature', label: 'Signatur', title: 'Signaturfeld platzieren' },
  { id: 'highlight', label: 'Markieren', title: 'Textmarkierung zeichnen' },
  { id: 'note', label: 'Notiz', title: 'Notiz-Markierung setzen' },
]

export default function Toolbar({
  fileName,
  dirty,
  tool,
  zoom,
  canSave,
  onOpen,
  onSave,
  onSaveAs,
  onPrint,
  onTool,
  onZoom,
  onSettings,
  onExportJson,
  onExportCsv,
}: Props) {
  return (
    <header className="toolbar">
      <div className="brand">
        <div className="brand-mark">AF</div>
        <div className="brand-name">AcroForm PDF</div>
      </div>

      <div className="toolbar-group">
        <button type="button" className="tool-btn" onClick={onOpen} title="PDF öffnen">
          <span className="label">Öffnen</span>
        </button>
        <button
          type="button"
          className="tool-btn primary"
          onClick={onSave}
          disabled={!canSave}
          title="Speichern"
        >
          <span className="label">Speichern</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onSaveAs}
          disabled={!canSave}
          title="Speichern unter"
        >
          <span className="label">Unter…</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onPrint}
          disabled={!canSave}
          title="Drucken"
        >
          <span className="label">Drucken</span>
        </button>
      </div>

      <div className="toolbar-group">
        <button
          type="button"
          className="tool-btn"
          onClick={onExportJson}
          disabled={!canSave}
          title="Felder als JSON exportieren"
        >
          <span className="label">JSON</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onExportCsv}
          disabled={!canSave}
          title="Felder als CSV exportieren"
        >
          <span className="label">CSV</span>
        </button>
      </div>

      {fileName && (
        <div className="file-meta" title={fileName}>
          {fileName}
          {dirty ? ' •' : ''}
        </div>
      )}

      <div className="toolbar-spacer" />

      <div className="toolbar-group tools-scroll">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tool-btn${tool === t.id ? ' active' : ''}`}
            title={t.title}
            onClick={() => onTool(t.id)}
            disabled={!canSave && t.id !== 'select'}
          >
            <span className="label">{t.label}</span>
          </button>
        ))}
      </div>

      <div className="toolbar-group">
        <button
          type="button"
          className="tool-btn"
          title="Verkleinern"
          onClick={() => onZoom(Math.max(0.5, Math.round((zoom - 0.1) * 10) / 10))}
        >
          −
        </button>
        <button
          type="button"
          className="tool-btn"
          title="Zoom zurücksetzen"
          onClick={() => onZoom(1.15)}
        >
          <span className="label">{Math.round(zoom * 100)}%</span>
        </button>
        <button
          type="button"
          className="tool-btn"
          title="Vergrößern"
          onClick={() => onZoom(Math.min(3, Math.round((zoom + 0.1) * 10) / 10))}
        >
          +
        </button>
      </div>

      <button type="button" className="tool-btn" onClick={onSettings} title="Einstellungen">
        <span className="label">Einstellungen</span>
      </button>
    </header>
  )
}
