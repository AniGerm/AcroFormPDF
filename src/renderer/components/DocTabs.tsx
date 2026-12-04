interface Tab {
  id: string
  title: string
  dirty: boolean
}

interface Props {
  tabs: Tab[]
  activeId: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
}

export default function DocTabs({ tabs, activeId, onSelect, onClose, onNew }: Props) {
  return (
    <div className="doc-tabs">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`doc-tab${activeId === t.id ? ' active' : ''}`}
          onClick={() => onSelect(t.id)}
        >
          <span className="doc-tab-title">
            {t.title}
            {t.dirty ? ' •' : ''}
          </span>
          <span
            className="doc-tab-close"
            onClick={(e) => {
              e.stopPropagation()
              onClose(t.id)
            }}
            title="Schließen"
          >
            ×
          </span>
        </button>
      ))}
      <button type="button" className="doc-tab add" onClick={onNew} title="PDF öffnen">
        +
      </button>
    </div>
  )
}
