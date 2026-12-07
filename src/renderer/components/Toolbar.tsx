import type { ToolMode } from '../../shared/types'

interface Props {
  fileName: string | null
  dirty: boolean
  tool: ToolMode
  zoom: number
  canSave: boolean
  canUndo: boolean
  canRedo: boolean
  onOpen: () => void
  onSave: () => void
  onPrint: () => void
  onUndo: () => void
  onRedo: () => void
  onTool: (tool: ToolMode) => void
  onZoom: (zoom: number) => void
  onSettings: () => void
  onToggleNav: () => void
  onAnalyze?: () => void
}

const TOOL_GROUPS: { id: ToolMode; label: string; title: string }[][] = [
  [
    { id: 'select', label: 'Bearbeiten', title: 'Felder bearbeiten' },
    { id: 'fill', label: 'Befüllen', title: 'Felder befüllen' },
  ],
  [
    { id: 'text', label: 'Text', title: 'Textfeld' },
    { id: 'dropdown', label: 'Liste', title: 'Dropdown' },
    { id: 'listbox', label: 'Listbox', title: 'Listenfeld' },
    { id: 'checkbox', label: 'Check', title: 'Checkbox' },
    { id: 'radio', label: 'Radio', title: 'Radio' },
    { id: 'button', label: 'Button', title: 'Schaltfläche' },
    { id: 'signature', label: 'Signatur', title: 'Signaturfeld' },
  ],
  [
    { id: 'highlight', label: 'Markieren', title: 'Highlighter' },
    { id: 'underline', label: 'Unterstr.', title: 'Unterstreichen' },
    { id: 'strike', label: 'Durchstr.', title: 'Durchstreichen' },
    { id: 'note', label: 'Notiz', title: 'Notiz' },
    { id: 'textbox', label: 'Textbox', title: 'Textannotation' },
    { id: 'ink', label: 'Stift', title: 'Freihand' },
    { id: 'rect', label: 'Rechteck', title: 'Rechteck' },
    { id: 'ellipse', label: 'Ellipse', title: 'Ellipse' },
    { id: 'arrow', label: 'Pfeil', title: 'Pfeil' },
    { id: 'stamp', label: 'Stempel', title: 'Stempel' },
    { id: 'redact', label: 'Schwärzen', title: 'Schwärzung' },
  ],
]

export default function Toolbar(props: Props) {
  const {
    fileName,
    dirty,
    tool,
    zoom,
    canSave,
    canUndo,
    canRedo,
    onOpen,
    onSave,
    onPrint,
    onUndo,
    onRedo,
    onTool,
    onZoom,
    onSettings,
    onToggleNav,
    onAnalyze,
  } = props

  return (
    <div className="toolbar-stack">
      <header className="toolbar">
        <div className="brand">
          <div className="brand-mark">AF</div>
          <div className="brand-name">AcroForm PDF</div>
        </div>

        <div className="toolbar-group">
          <button type="button" className="tool-btn" onClick={onToggleNav} title="Navigation">
            Nav
          </button>
          <button type="button" className="tool-btn" onClick={onOpen}>
            <span className="label">Öffnen</span>
          </button>
          <button type="button" className="tool-btn primary" onClick={onSave} disabled={!canSave}>
            <span className="label">Speichern</span>
          </button>
          <button type="button" className="tool-btn" onClick={onPrint} disabled={!canSave}>
            <span className="label">Drucken</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={onAnalyze}
            disabled={!canSave}
            title="Formular analysieren — Textfelder für leere Zellen vorschlagen (Strg+Umschalt+A)"
          >
            <span className="label">Analyse</span>
          </button>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="tool-btn"
            onClick={onUndo}
            disabled={!canUndo}
            title="Rückgängig"
          >
            ↶
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={onRedo}
            disabled={!canRedo}
            title="Wiederholen"
          >
            ↷
          </button>
        </div>

        {fileName && (
          <div className="file-meta" title={fileName}>
            {fileName}
            {dirty ? ' •' : ''}
          </div>
        )}

        <div className="toolbar-spacer" />

        <div className="toolbar-group">
          <button
            type="button"
            className="tool-btn"
            onClick={() => onZoom(Math.max(0.4, Math.round((zoom - 0.1) * 10) / 10))}
          >
            −
          </button>
          <button type="button" className="tool-btn" onClick={() => onZoom(1.15)}>
            <span className="label">{Math.round(zoom * 100)}%</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={() => onZoom(Math.min(4, Math.round((zoom + 0.1) * 10) / 10))}
          >
            +
          </button>
        </div>

        <button type="button" className="tool-btn" onClick={onSettings}>
          <span className="label">Einstellungen</span>
        </button>
      </header>

      <div className="toolbar tools-row" role="toolbar" aria-label="Werkzeuge">
        <div className="tools-scroll">
          {TOOL_GROUPS.map((group, gi) => (
            <div key={gi} className="toolbar-group">
              {group.map((t) => (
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
          ))}
        </div>
      </div>
    </div>
  )
}
