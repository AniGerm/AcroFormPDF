import type { LucideIcon } from 'lucide-react'
import {
  ArrowRight,
  CheckSquare,
  Circle,
  CircleDot,
  FileSearch,
  Flag,
  FolderOpen,
  Highlighter,
  List,
  ListOrdered,
  Minus,
  MousePointer2,
  NotebookPen,
  PanelLeft,
  PanelRight,
  PenLine,
  Pencil,
  Printer,
  RectangleHorizontal,
  Redo2,
  Save,
  Settings,
  Stamp,
  Strikethrough,
  Type,
  Underline,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { ToolMode } from '../../shared/types'

interface Props {
  fileName: string | null
  dirty: boolean
  lastSavedAt: number | null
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
  onToggleSidebar: () => void
  sidebarOpen: boolean
  onAnalyze?: () => void
}

function isToolActive(current: ToolMode, id: ToolMode): boolean {
  return current === id
}

const TOOL_GROUPS: { id: ToolMode; label: string; title: string; Icon: LucideIcon }[][] = [
  [
    { id: 'select', label: 'Maus', title: 'Maus / Auswahl — Felder wählen und verschieben (Esc)', Icon: MousePointer2 },
    { id: 'fill', label: 'Befüllen', title: 'Felder befüllen', Icon: Pencil },
  ],
  [
    { id: 'text', label: 'Text', title: 'Textfeld', Icon: Type },
    { id: 'dropdown', label: 'Liste', title: 'Dropdown', Icon: List },
    { id: 'listbox', label: 'Listbox', title: 'Listenfeld', Icon: ListOrdered },
    {
      id: 'checkbox',
      label: 'Check',
      title: 'Checkbox (mehrere unabhängig möglich)',
      Icon: CheckSquare,
    },
    {
      id: 'radio',
      label: 'Radio',
      title: 'Radio (eine Option aus derselben Gruppe)',
      Icon: CircleDot,
    },
    {
      id: 'button',
      label: 'Button',
      title: 'Schaltfläche (Push-Button: Drucken/Speichern/… — kein Datenfeld)',
      Icon: RectangleHorizontal,
    },
    { id: 'signature', label: 'Signatur', title: 'Signaturfeld', Icon: PenLine },
  ],
  [
    { id: 'highlight', label: 'Markieren', title: 'Highlighter', Icon: Highlighter },
    { id: 'underline', label: 'Unterstr.', title: 'Unterstreichen', Icon: Underline },
    { id: 'strike', label: 'Durchstr.', title: 'Durchstreichen', Icon: Strikethrough },
    {
      id: 'note',
      label: 'Notiz',
      title: 'Notizkasten ziehen — kurzer Klick setzt eine Fahne. Text danach direkt eintippen.',
      Icon: NotebookPen,
    },
    {
      id: 'flag',
      label: 'Fahne',
      title: 'Kommentar-Fahne an eine Stelle heften und sofort beschreiben.',
      Icon: Flag,
    },
    { id: 'textbox', label: 'Textbox', title: 'Textannotation — nach dem Setzen direkt tippen', Icon: Type },
    { id: 'ink', label: 'Stift', title: 'Freihand', Icon: Pencil },
    { id: 'rect', label: 'Rechteck', title: 'Rechteck', Icon: RectangleHorizontal },
    { id: 'ellipse', label: 'Ellipse', title: 'Ellipse', Icon: Circle },
    { id: 'arrow', label: 'Pfeil', title: 'Pfeil', Icon: ArrowRight },
    { id: 'stamp', label: 'Stempel', title: 'Stempel', Icon: Stamp },
    { id: 'redact', label: 'Schwärzen', title: 'Schwärzung', Icon: Minus },
  ],
]

function formatSavedAt(ts: number | null): string {
  if (ts == null) return 'noch nicht gespeichert'
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `gespeichert ${hh}:${mm}`
}

export default function Toolbar(props: Props) {
  const {
    fileName,
    dirty,
    lastSavedAt,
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
    onToggleSidebar,
    sidebarOpen,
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
          <button type="button" className="tool-btn" onClick={onToggleNav} title="Seitenvorschau ein-/ausfahren">
            <PanelLeft size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">Seiten</span>
          </button>
          <button
            type="button"
            className={`tool-btn${sidebarOpen ? ' active' : ''}`}
            onClick={onToggleSidebar}
            title="Eigenschaften ein-/ausklappen"
          >
            <PanelRight size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">Eigenschaften</span>
          </button>
          <button type="button" className="tool-btn" onClick={onOpen} title="Öffnen">
            <FolderOpen size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">Öffnen</span>
          </button>
          <button
            type="button"
            className={`tool-btn primary${dirty && canSave ? ' dirty' : ''}`}
            onClick={onSave}
            disabled={!canSave}
            title="Speichern"
          >
            <Save size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">Speichern</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={onPrint}
            disabled={!canSave}
            title="Drucken"
          >
            <Printer size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">Drucken</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={onAnalyze}
            disabled={!canSave}
            title="Formular analysieren — Textfelder für leere Zellen vorschlagen (Strg+Umschalt+A)"
          >
            <FileSearch size={16} strokeWidth={1.75} aria-hidden />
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
            <Undo2 size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">Zurück</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            onClick={onRedo}
            disabled={!canRedo}
            title="Wiederholen"
          >
            <Redo2 size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">Vor</span>
          </button>
        </div>

        {fileName && (
          <div className="file-meta" title={fileName}>
            {fileName}
            {dirty ? ' •' : ''}
            {' · '}
            {formatSavedAt(lastSavedAt)}
          </div>
        )}

        <div className="toolbar-spacer" />

        <div className="toolbar-group">
          <button
            type="button"
            className="tool-btn"
            title="Verkleinern"
            onClick={() => onZoom(Math.max(0.4, Math.round((zoom - 0.1) * 10) / 10))}
          >
            <ZoomOut size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">−</span>
          </button>
          <button type="button" className="tool-btn" title="Zoom zurücksetzen" onClick={() => onZoom(1.15)}>
            <span className="label">{Math.round(zoom * 100)}%</span>
          </button>
          <button
            type="button"
            className="tool-btn"
            title="Vergrößern"
            onClick={() => onZoom(Math.min(4, Math.round((zoom + 0.1) * 10) / 10))}
          >
            <ZoomIn size={16} strokeWidth={1.75} aria-hidden />
            <span className="label">+</span>
          </button>
        </div>

        <button type="button" className="tool-btn" onClick={onSettings} title="Einstellungen">
          <Settings size={16} strokeWidth={1.75} aria-hidden />
          <span className="label">Einstellungen</span>
        </button>
      </header>

      <div className="toolbar tools-row" role="toolbar" aria-label="Werkzeuge">
        <div className="tools-scroll">
          {TOOL_GROUPS.map((group, gi) => (
            <div key={gi} className="toolbar-group">
              {group.map((t) => {
                const Icon = t.Icon
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`tool-btn${isToolActive(tool, t.id) ? ' active' : ''}`}
                    title={t.title}
                    onClick={() => onTool(t.id)}
                    disabled={!canSave && t.id !== 'select'}
                  >
                    <Icon size={16} strokeWidth={1.75} aria-hidden />
                    <span className="label">{t.label}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
