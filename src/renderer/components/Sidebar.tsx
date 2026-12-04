import type {
  Annotation,
  CalculateOp,
  FavoriteField,
  FormField,
} from '../../shared/types'
import { createFieldId } from '../../shared/types'

type Tab = 'fields' | 'favorites' | 'marks'

interface Props {
  tab: Tab
  onTab: (tab: Tab) => void
  fields: FormField[]
  annotations: Annotation[]
  selectedIds: string[]
  selectedAnnotationId: string | null
  onSelect: (ids: string[]) => void
  onSelectAnnotation: (id: string | null) => void
  onUpdateField: (id: string, patch: Partial<FormField>) => void
  onUpdateAnnotation: (id: string, patch: Partial<Annotation>) => void
  onDeleteSelected: () => void
  favorites: FavoriteField[]
  onFavoritesChange: (favs: FavoriteField[]) => void
  onPlaceFavorite: (fav: FavoriteField) => void
  onExportFavorites: () => void
  onImportFavorites: () => void
}

const FONTS = [
  'Helvetica',
  'Helvetica-Bold',
  'Times',
  'Times-Bold',
  'Courier',
  'Courier-Bold',
]

const OPS: CalculateOp[] = ['SUM', 'AVG', 'PRD', 'MIN', 'MAX', 'SUB']

const TYPE_LABEL: Record<string, string> = {
  text: 'Textfeld',
  dropdown: 'Dropdown',
  checkbox: 'Checkbox',
  radio: 'Radio',
  signature: 'Signatur',
}

export default function Sidebar({
  tab,
  onTab,
  fields,
  annotations,
  selectedIds,
  selectedAnnotationId,
  onSelect,
  onSelectAnnotation,
  onUpdateField,
  onUpdateAnnotation,
  onDeleteSelected,
  favorites,
  onFavoritesChange,
  onPlaceFavorite,
  onExportFavorites,
  onImportFavorites,
}: Props) {
  const selected = fields.find((f) => f.id === selectedIds[0]) ?? null
  const selectedAnn = annotations.find((a) => a.id === selectedAnnotationId) ?? null
  const textFields = fields.filter((f) => f.type === 'text')

  function addCurrentToFavorites() {
    if (!selected) return
    const fav: FavoriteField = {
      id: createFieldId(),
      name: selected.name,
      type: selected.type,
      fontSize: selected.fontSize,
      fontFamily: selected.fontFamily,
      align: selected.align,
      multiline: selected.multiline,
      options: [...selected.options],
      radioGroup: selected.radioGroup,
      exportValue: selected.exportValue,
    }
    onFavoritesChange([fav, ...favorites.filter((f) => f.name !== fav.name)])
  }

  function removeFavorite(id: string) {
    onFavoritesChange(favorites.filter((f) => f.id !== id))
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-tabs">
        <button
          type="button"
          className={`sidebar-tab${tab === 'fields' ? ' active' : ''}`}
          onClick={() => onTab('fields')}
        >
          Felder
        </button>
        <button
          type="button"
          className={`sidebar-tab${tab === 'marks' ? ' active' : ''}`}
          onClick={() => onTab('marks')}
        >
          Marken
        </button>
        <button
          type="button"
          className={`sidebar-tab${tab === 'favorites' ? ' active' : ''}`}
          onClick={() => onTab('favorites')}
        >
          Favoriten
        </button>
      </div>

      <div className="sidebar-body">
        {tab === 'fields' && (
          <>
            <h3 className="panel-title">Auf dem Formular</h3>
            {fields.length === 0 ? (
              <p className="muted">Noch keine Felder. Werkzeug wählen und auf dem PDF aufziehen.</p>
            ) : (
              <div className="field-list">
                {fields.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`field-list-item${selectedIds.includes(f.id) ? ' selected' : ''}`}
                    data-type={f.type}
                    onClick={() => onSelect([f.id])}
                  >
                    <span className="dot" />
                    <span className="meta">
                      <div className="name">{f.name}</div>
                      <div className="sub">
                        {TYPE_LABEL[f.type]} · Seite {f.pageIndex + 1}
                      </div>
                    </span>
                  </button>
                ))}
              </div>
            )}

            {selected && (
              <>
                <h3 className="panel-title">Eigenschaften</h3>
                <div className="form-grid">
                  <div className="form-row">
                    <label htmlFor="field-name">Tag / Feldname (T2med)</label>
                    <input
                      id="field-name"
                      value={selected.name}
                      onChange={(e) => onUpdateField(selected.id, { name: e.target.value })}
                    />
                  </div>

                  <div className="form-row">
                    <label htmlFor="field-type">Typ</label>
                    <select
                      id="field-type"
                      value={selected.type}
                      onChange={(e) =>
                        onUpdateField(selected.id, {
                          type: e.target.value as FormField['type'],
                        })
                      }
                    >
                      <option value="text">Textfeld</option>
                      <option value="dropdown">Dropdown</option>
                      <option value="checkbox">Checkbox</option>
                      <option value="radio">Radio</option>
                      <option value="signature">Signatur</option>
                    </select>
                  </div>

                  {(selected.type === 'text' || selected.type === 'dropdown') && (
                    <div className="form-row">
                      <label htmlFor="field-value">Inhalt / Testwert</label>
                      {selected.type === 'dropdown' ? (
                        <select
                          id="field-value"
                          value={selected.value}
                          onChange={(e) =>
                            onUpdateField(selected.id, { value: e.target.value })
                          }
                        >
                          <option value="">—</option>
                          {selected.options.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <textarea
                          id="field-value"
                          value={selected.value}
                          onChange={(e) =>
                            onUpdateField(selected.id, { value: e.target.value })
                          }
                          placeholder="Text eingeben…"
                        />
                      )}
                    </div>
                  )}

                  {selected.type === 'checkbox' && (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={selected.checked}
                        onChange={(e) =>
                          onUpdateField(selected.id, { checked: e.target.checked })
                        }
                      />
                      Aktiviert
                    </label>
                  )}

                  {(selected.type === 'text' || selected.type === 'dropdown') && (
                    <>
                      <div className="form-row inline">
                        <div>
                          <label htmlFor="font-family">Schrift</label>
                          <select
                            id="font-family"
                            value={selected.fontFamily}
                            onChange={(e) =>
                              onUpdateField(selected.id, { fontFamily: e.target.value })
                            }
                          >
                            {FONTS.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="font-size">Größe</label>
                          <input
                            id="font-size"
                            type="number"
                            min={6}
                            max={72}
                            value={selected.fontSize}
                            onChange={(e) =>
                              onUpdateField(selected.id, {
                                fontSize: Number(e.target.value) || 11,
                              })
                            }
                          />
                        </div>
                      </div>

                      {selected.type === 'text' && (
                        <>
                          <div className="form-row">
                            <label htmlFor="align">Ausrichtung</label>
                            <select
                              id="align"
                              value={selected.align}
                              onChange={(e) =>
                                onUpdateField(selected.id, {
                                  align: e.target.value as FormField['align'],
                                })
                              }
                            >
                              <option value="left">Links</option>
                              <option value="center">Mitte</option>
                              <option value="right">Rechts</option>
                            </select>
                          </div>
                          <label className="check-row">
                            <input
                              type="checkbox"
                              checked={selected.multiline}
                              onChange={(e) =>
                                onUpdateField(selected.id, { multiline: e.target.checked })
                              }
                            />
                            Mehrzeilig
                          </label>
                        </>
                      )}
                    </>
                  )}

                  {selected.type === 'dropdown' && (
                    <div className="form-row">
                      <label htmlFor="options">Optionen (eine pro Zeile)</label>
                      <textarea
                        id="options"
                        value={selected.options.join('\n')}
                        onChange={(e) =>
                          onUpdateField(selected.id, {
                            options: e.target.value
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                      />
                    </div>
                  )}

                  {selected.type === 'radio' && (
                    <>
                      <div className="form-row">
                        <label htmlFor="radio-group">Gruppe</label>
                        <input
                          id="radio-group"
                          value={selected.radioGroup}
                          onChange={(e) =>
                            onUpdateField(selected.id, { radioGroup: e.target.value })
                          }
                        />
                      </div>
                      <div className="form-row">
                        <label htmlFor="export-value">Exportwert</label>
                        <input
                          id="export-value"
                          value={selected.exportValue}
                          onChange={(e) =>
                            onUpdateField(selected.id, { exportValue: e.target.value })
                          }
                        />
                      </div>
                    </>
                  )}

                  {selected.type === 'text' && (
                    <>
                      <h3 className="panel-title">Berechnung</h3>
                      <div className="form-row">
                        <label htmlFor="calc-op">Operation</label>
                        <select
                          id="calc-op"
                          value={selected.calculateOp ?? ''}
                          onChange={(e) =>
                            onUpdateField(selected.id, {
                              calculateOp: (e.target.value || null) as CalculateOp | null,
                            })
                          }
                        >
                          <option value="">Keine</option>
                          {OPS.map((op) => (
                            <option key={op} value={op}>
                              {op}
                            </option>
                          ))}
                        </select>
                      </div>
                      {selected.calculateOp && (
                        <div className="form-row">
                          <label>Quellfelder</label>
                          <div>
                            {textFields
                              .filter((f) => f.id !== selected.id)
                              .map((f) => (
                                <label key={f.id} className="check-row">
                                  <input
                                    type="checkbox"
                                    checked={selected.calculateFrom.includes(f.name)}
                                    onChange={(e) => {
                                      const set = new Set(selected.calculateFrom)
                                      if (e.target.checked) set.add(f.name)
                                      else set.delete(f.name)
                                      onUpdateField(selected.id, {
                                        calculateFrom: [...set],
                                      })
                                    }}
                                  />
                                  {f.name}
                                </label>
                              ))}
                            {textFields.length <= 1 && (
                              <p className="muted">Weitere Textfelder anlegen, um zu berechnen.</p>
                            )}
                          </div>
                        </div>
                      )}
                      {selected.calculateScript && (
                        <p className="hint">
                          Vorhandenes Script erhalten:{' '}
                          <code>{selected.calculateScript.slice(0, 80)}…</code>
                        </p>
                      )}
                    </>
                  )}

                  <div className="btn-row">
                    <button type="button" className="btn primary" onClick={addCurrentToFavorites}>
                      Als Favorit
                    </button>
                    <button type="button" className="btn danger" onClick={onDeleteSelected}>
                      Löschen
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {tab === 'marks' && (
          <>
            <h3 className="panel-title">Markierungen</h3>
            {annotations.length === 0 ? (
              <p className="muted">
                Mit „Markieren“ oder „Notiz“ auf dem PDF aufziehen.
              </p>
            ) : (
              <div className="field-list">
                {annotations.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`field-list-item${selectedAnnotationId === a.id ? ' selected' : ''}`}
                    onClick={() => {
                      onSelect([])
                      onSelectAnnotation(a.id)
                    }}
                  >
                    <span className="dot" style={{ background: a.color || '#ffe066' }} />
                    <span className="meta">
                      <div className="name">
                        {a.type === 'note' ? a.text || 'Notiz' : 'Markierung'}
                      </div>
                      <div className="sub">
                        {a.type === 'highlight' ? 'Highlighter' : 'Notiz'} · Seite{' '}
                        {a.pageIndex + 1}
                      </div>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {selectedAnn && (
              <div className="form-grid">
                <div className="form-row">
                  <label htmlFor="ann-color">Farbe</label>
                  <input
                    id="ann-color"
                    type="color"
                    value={selectedAnn.color || '#ffe066'}
                    onChange={(e) =>
                      onUpdateAnnotation(selectedAnn.id, { color: e.target.value })
                    }
                  />
                </div>
                {selectedAnn.type === 'note' && (
                  <div className="form-row">
                    <label htmlFor="ann-text">Notiztext</label>
                    <textarea
                      id="ann-text"
                      value={selectedAnn.text}
                      onChange={(e) =>
                        onUpdateAnnotation(selectedAnn.id, { text: e.target.value })
                      }
                    />
                  </div>
                )}
                <div className="btn-row">
                  <button type="button" className="btn danger" onClick={onDeleteSelected}>
                    Löschen
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'favorites' && (
          <>
            <h3 className="panel-title">Tag-Bibliothek</h3>
            <p className="muted" style={{ marginBottom: 12 }}>
              Favoriten speichern Tags für mehrere Formulare. Klick platziert das Feld (Auswahl-Werkzeug).
            </p>
            <div className="btn-row" style={{ marginBottom: 12 }}>
              <button type="button" className="btn" onClick={onImportFavorites}>
                Import
              </button>
              <button type="button" className="btn" onClick={onExportFavorites}>
                Export
              </button>
            </div>
            {favorites.length === 0 ? (
              <p className="muted">Noch keine Favoriten. Feld auswählen → „Als Favorit“.</p>
            ) : (
              favorites.map((fav) => (
                <div key={fav.id} className="fav-item" data-type={fav.type}>
                  <span className="dot" />
                  <div className="grow">
                    <div className="name">{fav.name}</div>
                    <div className="sub">{TYPE_LABEL[fav.type]}</div>
                  </div>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => onPlaceFavorite(fav)}
                    title="Auf Formular platzieren"
                  >
                    Platzieren
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => removeFavorite(fav.id)}
                    title="Entfernen"
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </>
        )}
      </div>
    </aside>
  )
}
