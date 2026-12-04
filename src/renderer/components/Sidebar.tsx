import type {
  Annotation,
  CalculateOp,
  DocumentMeta,
  FavoriteField,
  FieldFormat,
  FormField,
} from '../../shared/types'
import { createFieldId } from '../../shared/types'

type Tab = 'fields' | 'marks' | 'favorites' | 'doc'

interface Props {
  tab: Tab
  onTab: (tab: Tab) => void
  fields: FormField[]
  annotations: Annotation[]
  meta: DocumentMeta
  selectedIds: string[]
  selectedAnnotationId: string | null
  onSelect: (ids: string[]) => void
  onSelectAnnotation: (id: string | null) => void
  onUpdateField: (id: string, patch: Partial<FormField>) => void
  onUpdateAnnotation: (id: string, patch: Partial<Annotation>) => void
  onUpdateMeta: (patch: Partial<DocumentMeta>) => void
  onDeleteSelected: () => void
  onRecalc: () => void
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
  listbox: 'Listbox',
  checkbox: 'Checkbox',
  radio: 'Radio',
  signature: 'Signatur',
  button: 'Button',
}

export default function Sidebar(props: Props) {
  const {
    tab,
    onTab,
    fields,
    annotations,
    meta,
    selectedIds,
    selectedAnnotationId,
    onSelect,
    onSelectAnnotation,
    onUpdateField,
    onUpdateAnnotation,
    onUpdateMeta,
    onDeleteSelected,
    onRecalc,
    favorites,
    onFavoritesChange,
    onPlaceFavorite,
    onExportFavorites,
    onImportFavorites,
  } = props

  const selected = fields.find((f) => f.id === selectedIds[0]) ?? null
  const selectedAnn = annotations.find((a) => a.id === selectedAnnotationId) ?? null
  const textFields = fields.filter((f) => f.type === 'text')

  function addFavorite() {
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
      required: selected.required,
      tooltip: selected.tooltip,
      format: selected.format,
    }
    onFavoritesChange([fav, ...favorites.filter((f) => f.name !== fav.name)])
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-tabs">
        {(
          [
            ['fields', 'Felder'],
            ['marks', 'Marken'],
            ['doc', 'Dokument'],
            ['favorites', 'Favoriten'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`sidebar-tab${tab === id ? ' active' : ''}`}
            onClick={() => onTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="sidebar-body">
        {tab === 'fields' && (
          <>
            <div className="btn-row" style={{ marginBottom: 10 }}>
              <button type="button" className="btn" onClick={onRecalc}>
                Berechnungen
              </button>
            </div>
            <h3 className="panel-title">Auf dem Formular</h3>
            {fields.length === 0 ? (
              <p className="muted">Noch keine Felder.</p>
            ) : (
              <div className="field-list">
                {[...fields]
                  .sort((a, b) => a.tabOrder - b.tabOrder)
                  .map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`field-list-item${selectedIds.includes(f.id) ? ' selected' : ''}`}
                      data-type={f.type}
                      onClick={() => onSelect([f.id])}
                    >
                      <span className="dot" />
                      <span className="meta">
                        <div className="name">
                          {f.tabOrder}. {f.name}
                          {f.required ? ' *' : ''}
                        </div>
                        <div className="sub">
                          {TYPE_LABEL[f.type] || f.type} · S{f.pageIndex + 1}
                          {f.value ? ` · ${f.value}` : ''}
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
                    <label>Tag / Feldname</label>
                    <input
                      value={selected.name}
                      onChange={(e) => onUpdateField(selected.id, { name: e.target.value })}
                    />
                  </div>
                  <div className="form-row inline">
                    <div>
                      <label>Typ</label>
                      <select
                        value={selected.type}
                        onChange={(e) =>
                          onUpdateField(selected.id, {
                            type: e.target.value as FormField['type'],
                          })
                        }
                      >
                        {Object.entries(TYPE_LABEL).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label>Tab-Reihenfolge</label>
                      <input
                        type="number"
                        value={selected.tabOrder}
                        onChange={(e) =>
                          onUpdateField(selected.id, {
                            tabOrder: Number(e.target.value) || 0,
                          })
                        }
                      />
                    </div>
                  </div>
                  <div className="form-row">
                    <label>Tooltip</label>
                    <input
                      value={selected.tooltip}
                      onChange={(e) => onUpdateField(selected.id, { tooltip: e.target.value })}
                    />
                  </div>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={selected.required}
                      onChange={(e) =>
                        onUpdateField(selected.id, { required: e.target.checked })
                      }
                    />
                    Pflichtfeld
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={selected.readOnly}
                      onChange={(e) =>
                        onUpdateField(selected.id, { readOnly: e.target.checked })
                      }
                    />
                    Schreibgeschützt
                  </label>

                  {(selected.type === 'text' ||
                    selected.type === 'dropdown' ||
                    selected.type === 'listbox') && (
                    <>
                      <div className="form-row">
                        <label>Inhalt / Testwert</label>
                        {selected.type === 'text' ? (
                          <textarea
                            value={selected.value}
                            onChange={(e) =>
                              onUpdateField(selected.id, { value: e.target.value })
                            }
                          />
                        ) : (
                          <select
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
                        )}
                      </div>
                      <div className="form-row inline">
                        <div>
                          <label>Schrift</label>
                          <select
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
                          <label>Größe</label>
                          <input
                            type="number"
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
                            <label>Format</label>
                            <select
                              value={selected.format}
                              onChange={(e) =>
                                onUpdateField(selected.id, {
                                  format: e.target.value as FieldFormat,
                                })
                              }
                            >
                              <option value="none">Kein</option>
                              <option value="number">Zahl</option>
                              <option value="date">Datum</option>
                              <option value="percent">Prozent</option>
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

                  {(selected.type === 'dropdown' || selected.type === 'listbox') && (
                    <div className="form-row">
                      <label>Optionen</label>
                      <textarea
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

                  {selected.type === 'radio' && (
                    <>
                      <div className="form-row">
                        <label>Gruppe</label>
                        <input
                          value={selected.radioGroup}
                          onChange={(e) =>
                            onUpdateField(selected.id, { radioGroup: e.target.value })
                          }
                        />
                      </div>
                      <div className="form-row">
                        <label>Exportwert</label>
                        <input
                          value={selected.exportValue}
                          onChange={(e) =>
                            onUpdateField(selected.id, { exportValue: e.target.value })
                          }
                        />
                      </div>
                    </>
                  )}

                  {selected.type === 'button' && (
                    <div className="form-row">
                      <label>Beschriftung</label>
                      <input
                        value={selected.buttonLabel}
                        onChange={(e) =>
                          onUpdateField(selected.id, { buttonLabel: e.target.value })
                        }
                      />
                    </div>
                  )}

                  {selected.type === 'signature' && (
                    <div className="form-row">
                      <label>Signaturtext (Darstellung)</label>
                      <input
                        value={selected.value}
                        onChange={(e) => onUpdateField(selected.id, { value: e.target.value })}
                        placeholder="Name / Zeichen"
                      />
                    </div>
                  )}

                  {selected.type === 'text' && (
                    <>
                      <h3 className="panel-title">Berechnung</h3>
                      <div className="form-row">
                        <label>Operation</label>
                        <select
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
                      {selected.calculateOp &&
                        textFields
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
                    </>
                  )}

                  <div className="btn-row">
                    <button type="button" className="btn primary" onClick={addFavorite}>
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
            <h3 className="panel-title">Annotationen</h3>
            {annotations.length === 0 ? (
              <p className="muted">Noch keine Markierungen.</p>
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
                    <span className="dot" style={{ background: a.color }} />
                    <span className="meta">
                      <div className="name">{a.text || a.type}</div>
                      <div className="sub">
                        {a.type} · S{a.pageIndex + 1}
                        {a.author ? ` · ${a.author}` : ''}
                      </div>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {selectedAnn && (
              <div className="form-grid">
                <div className="form-row">
                  <label>Farbe</label>
                  <input
                    type="color"
                    value={selectedAnn.color || '#ffe066'}
                    onChange={(e) =>
                      onUpdateAnnotation(selectedAnn.id, { color: e.target.value })
                    }
                  />
                </div>
                <div className="form-row">
                  <label>Text</label>
                  <textarea
                    value={selectedAnn.text}
                    onChange={(e) =>
                      onUpdateAnnotation(selectedAnn.id, { text: e.target.value })
                    }
                  />
                </div>
                <div className="btn-row">
                  <button type="button" className="btn danger" onClick={onDeleteSelected}>
                    Löschen
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'doc' && (
          <>
            <h3 className="panel-title">Kopf / Fuß / Wasserzeichen</h3>
            <div className="form-grid">
              <div className="form-row">
                <label>Kopfzeile</label>
                <input
                  value={meta.headerText}
                  onChange={(e) => onUpdateMeta({ headerText: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Fußzeile</label>
                <input
                  value={meta.footerText}
                  onChange={(e) => onUpdateMeta({ footerText: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Wasserzeichen</label>
                <input
                  value={meta.watermarkText}
                  onChange={(e) => onUpdateMeta({ watermarkText: e.target.value })}
                />
              </div>
              <div className="form-row">
                <label>Wasserzeichen-Deckkraft</label>
                <input
                  type="number"
                  min={0.05}
                  max={0.5}
                  step={0.01}
                  value={meta.watermarkOpacity}
                  onChange={(e) =>
                    onUpdateMeta({ watermarkOpacity: Number(e.target.value) || 0.18 })
                  }
                />
              </div>
            </div>
          </>
        )}

        {tab === 'favorites' && (
          <>
            <h3 className="panel-title">Tag-Bibliothek</h3>
            <div className="btn-row" style={{ marginBottom: 12 }}>
              <button type="button" className="btn" onClick={onImportFavorites}>
                Import
              </button>
              <button type="button" className="btn" onClick={onExportFavorites}>
                Export
              </button>
            </div>
            {favorites.map((fav) => (
              <div key={fav.id} className="fav-item" data-type={fav.type}>
                <span className="dot" />
                <div className="grow">
                  <div className="name">{fav.name}</div>
                  <div className="sub">{TYPE_LABEL[fav.type] || fav.type}</div>
                </div>
                <button type="button" className="btn ghost" onClick={() => onPlaceFavorite(fav)}>
                  Platzieren
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() =>
                    onFavoritesChange(favorites.filter((f) => f.id !== fav.id))
                  }
                >
                  ×
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </aside>
  )
}
