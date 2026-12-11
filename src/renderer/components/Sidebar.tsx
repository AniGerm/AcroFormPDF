import { useEffect, useMemo, useState } from 'react'
import type {
  Annotation,
  ButtonAction,
  CalculateOp,
  DocumentMeta,
  FavoriteField,
  FieldFormat,
  FormField,
} from '../../shared/types'
import { createFieldId } from '../../shared/types'
import CollapsibleSection from './CollapsibleSection'
import FieldHelpLabel from './FieldHelpLabel'
import PlaceholderSuggestInput from './PlaceholderSuggestInput'
import RichValueEditor from './RichValueEditor'
import {
  catalogDisplayName,
  catalogEntryToFavorite,
  filterCatalog,
  fuzzyScore,
  groupCatalog,
  uniqueFieldName,
} from '../lib/t2Catalog'
import {
  NOTE_BOX_COLOR,
  NOTE_FLAG_COLOR,
  STAMP_KIND_OPTIONS,
  annotationKindLabel,
  annotationListTitle,
  noteStyleOf,
  stampDisplayLabel,
  withAnnotationDefaults,
} from '../lib/annotationUtils'
import { cssFontFamily, normalizeTextStyle } from '../lib/textStyle'
import { looksLikeIcdField } from '../lib/icdCatalog'
import {
  DIAGNOSE_SLOT_KEYS,
  diagnoseSlotLabel,
  getDiagnoseSchluessel,
  isGenericDiagnoseTooltip,
  schluesselToSlot,
  setDiagnoseSchluessel,
  slotToSchluessel,
  type DiagnoseSlot,
} from '../lib/t2Diagnosen'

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
  onSyncIcdKlartexte?: () => void
}

const FONTS = ['Helvetica', 'Times', 'Courier']
const OPS: CalculateOp[] = ['SUM', 'AVG', 'PRD', 'MIN', 'MAX', 'SUB']
const BUTTON_ACTIONS: { value: ButtonAction; label: string }[] = [
  { value: 'none', label: 'Keine' },
  { value: 'print', label: 'Drucken' },
  { value: 'save', label: 'Speichern' },
  { value: 'reset', label: 'Felder zurücksetzen' },
  { value: 'calculate', label: 'Berechnung ausführen' },
]

const BUTTON_ACTION_HELP =
  'Pushbutton im AcroForm: die Schaltfläche speichert keinen Wert, sie löst eine Aktion aus. Acrobat kennt unter anderem Drucken (Named Action Print), Formular zurücksetzen (ResetForm), JavaScript (z. B. this.calculateNow()) und Senden. Ein stilles Speichern gibt es im PDF-Standard nicht.\n\nIn dieser App gilt die Aktion im Modus Ausfüllen. Drucken, Zurücksetzen und Berechnung werden in die PDF-Datei geschrieben. Speichern führt nur diese App aus — andere Reader blockieren es meist. Zurücksetzen leert hier Text, Auswahl und Häkchen (schreibgeschützte Felder und Buttons bleiben) und rechnet danach neu. Acrobat setzt mit ResetForm auf den Standardwert der Datei zurück.'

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
    onSyncIcdKlartexte,
  } = props

  const [catalogQuery, setCatalogQuery] = useState('')
  const [formListOpen, setFormListOpen] = useState(false)
  const [fieldListQuery, setFieldListQuery] = useState('')
  const [icdLinkOpen, setIcdLinkOpen] = useState(false)
  const selected = fields.find((f) => f.id === selectedIds[0]) ?? null
  useEffect(() => {
    setIcdLinkOpen(false)
  }, [selected?.id])
  const selectedAnnRaw = annotations.find((a) => a.id === selectedAnnotationId) ?? null
  const selectedAnn = useMemo(
    () => (selectedAnnRaw ? withAnnotationDefaults(selectedAnnRaw) : null),
    [selectedAnnRaw],
  )
  const textFields = fields.filter((f) => f.type === 'text')
  const catalogGroups = useMemo(
    () => groupCatalog(filterCatalog(catalogQuery)),
    [catalogQuery],
  )
  const filteredUserFavorites = useMemo(() => {
    const q = catalogQuery.trim()
    if (!q) return favorites
    return favorites.filter((f) => {
      const label = f.label ?? f.name
      const hay = `${label} ${f.name} ${f.type}`
      return hay.toLowerCase().includes(q.toLowerCase())
    })
  }, [favorites, catalogQuery])
  const filteredFormFields = useMemo(() => {
    const sorted = [...fields].sort((a, b) => a.tabOrder - b.tabOrder)
    const q = fieldListQuery.trim()
    if (!q) return sorted
    return sorted
      .map((f) => ({
        f,
        s: fuzzyScore(q, f.name, f.placeholder ?? '', f.tooltip, TYPE_LABEL[f.type] ?? f.type),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.f.tabOrder - b.f.tabOrder)
      .map((x) => x.f)
  }, [fields, fieldListQuery])

  function addFavorite() {
    if (!selected) return
    const fav: FavoriteField = {
      id: createFieldId(),
      name: selected.name,
      type: selected.type,
      fontSize: selected.fontSize,
      fontFamily: selected.fontFamily,
      fontBold: selected.fontBold,
      fontItalic: selected.fontItalic,
      fontUnderline: selected.fontUnderline,
      align: selected.align,
      multiline: selected.multiline,
      options: [...selected.options],
      radioGroup: selected.radioGroup,
      exportValue: selected.exportValue,
      required: selected.required,
      tooltip: selected.tooltip,
      placeholder: selected.placeholder,
      format: selected.format,
      label: selected.tooltip || selected.placeholder || selected.name,
    }
    onFavoritesChange([fav, ...favorites.filter((f) => f.name !== fav.name)])
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-tabs">
        {(
          [
            ['fields', 'Felder'],
            ['marks', 'Markierungen'],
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
                Berechnungen neu anwenden
              </button>
            </div>

            {selected ? (
              <>
                <FieldHelpLabel
                  as="h3"
                  label="Eigenschaften"
                  help="Technische und sichtbare Eigenschaften des markierten Feldes."
                />
                <div className="form-grid">
                  <FieldHelpLabel
                    as="h3"
                    label="Inhalt"
                    help="Sichtbarer Wert und Darstellung des Feldes zum Testen und Bearbeiten."
                  />

                  {(selected.type === 'text' ||
                    selected.type === 'dropdown' ||
                    selected.type === 'listbox') && (
                    <>
                      <div className="form-row">
                        <FieldHelpLabel
                          label="Inhalt / Testwert"
                          help="Feldwert zum Testen. Markierten Text kannst du wie in Word formatieren; ohne Markierung gilt die Formatierung für den ganzen Inhalt. Im PDF/T2med bleibt der Klartext erhalten."
                        />
                        {selected.type === 'text' ? (
                          <RichValueEditor
                            value={selected.value}
                            richValue={selected.richValue}
                            fontSize={selected.fontSize}
                            fontFamily={cssFontFamily(selected.fontFamily)}
                            fontBold={!!selected.fontBold}
                            fontItalic={!!selected.fontItalic}
                            fontUnderline={!!selected.fontUnderline}
                            multiline={selected.multiline}
                            onChange={(plain, richHtml) =>
                              onUpdateField(selected.id, { value: plain, richValue: richHtml })
                            }
                            onStyleChange={(patch) => {
                              const next = normalizeTextStyle({ ...selected, ...patch })
                              onUpdateField(selected.id, {
                                fontSize: next.fontSize,
                                fontFamily: next.fontFamily,
                                fontBold: next.fontBold,
                                fontItalic: next.fontItalic,
                                fontUnderline: next.fontUnderline,
                              })
                            }}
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
                          <FieldHelpLabel
                            label="Schrift"
                            help="PDF-Basisschrift. Fett/Kursiv über die Formatleiste am Inhalt."
                          />
                          <select
                            value={normalizeTextStyle(selected).fontFamily}
                            onChange={(e) =>
                              onUpdateField(selected.id, {
                                fontFamily: e.target.value,
                              })
                            }
                          >
                            {FONTS.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        </div>
                        {selected.type !== 'text' && (
                          <div>
                            <FieldHelpLabel
                              label="Größe"
                              help="Schriftgröße in Punkt (pt) innerhalb des Feldes."
                            />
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
                        )}
                      </div>
                    </>
                  )}

                  {(selected.type === 'dropdown' || selected.type === 'listbox') && (
                    <div className="form-row">
                      <FieldHelpLabel
                        label="Optionen"
                        help="Auswahlliste bearbeiten: Zeile hinzufügen oder entfernen. Jede Zeile ist ein Menüeintrag."
                      />
                      <div className="options-table" role="table" aria-label="Auswahloptionen">
                        <div className="options-table-head" role="row">
                          <span role="columnheader">Eintrag</span>
                          <span role="columnheader" className="options-table-actions">
                            Aktion
                          </span>
                        </div>
                        {(selected.options.length ? selected.options : ['']).map((opt, index) => (
                          <div className="options-table-row" role="row" key={`opt-${index}`}>
                            <input
                              role="cell"
                              type="text"
                              value={opt}
                              placeholder={`Option ${index + 1}`}
                              onChange={(e) => {
                                const next = [...selected.options]
                                if (!next.length) next.push('')
                                next[index] = e.target.value
                                const patch: Partial<FormField> = { options: next }
                                if (selected.value && !next.includes(selected.value)) {
                                  patch.value = ''
                                }
                                onUpdateField(selected.id, patch)
                              }}
                              onBlur={(e) => {
                                const cleaned = selected.options
                                  .map((s, i) => (i === index ? e.target.value.trim() : s))
                                  .filter((s) => s.length > 0)
                                const patch: Partial<FormField> = { options: cleaned }
                                if (selected.value && !cleaned.includes(selected.value)) {
                                  patch.value = ''
                                }
                                onUpdateField(selected.id, patch)
                              }}
                            />
                            <button
                              type="button"
                              className="options-row-btn"
                              title="Zeile entfernen"
                              aria-label={`Option ${index + 1} entfernen`}
                              disabled={selected.options.length <= 1 && !opt}
                              onClick={() => {
                                const next = selected.options.filter((_, i) => i !== index)
                                const patch: Partial<FormField> = { options: next }
                                if (selected.value && !next.includes(selected.value)) {
                                  patch.value = ''
                                }
                                onUpdateField(selected.id, patch)
                              }}
                            >
                              −
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          className="options-add-btn"
                          onClick={() =>
                            onUpdateField(selected.id, {
                              options: [...selected.options, ''],
                            })
                          }
                        >
                          + Zeile hinzufügen
                        </button>
                      </div>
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
                      <FieldHelpLabel
                        as="span"
                        label="Aktiviert"
                        help="Testwert der Checkbox. Jede Checkbox ist unabhängig — mehrere können gleichzeitig an sein (anders als Radio)."
                      />
                    </label>
                  )}

                  {selected.type === 'radio' && (
                    <>
                      <div className="form-row">
                        <FieldHelpLabel
                          label="Gruppe"
                          help="Radios mit gleichem Gruppennamen gehören zusammen: nur eine Option ist wählbar (XOR). Unterschiedliche Gruppen sind unabhängig."
                        />
                        <input
                          value={selected.radioGroup}
                          onChange={(e) =>
                            onUpdateField(selected.id, { radioGroup: e.target.value })
                          }
                        />
                      </div>
                      <div className="form-row">
                        <FieldHelpLabel
                          label="Exportwert"
                          help="Wert, den diese Radio-Option liefert, wenn sie gewählt ist (z. B. ja, m, 1)."
                        />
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
                    <>
                      <div className="form-row">
                        <FieldHelpLabel
                          label="Beschriftung"
                          help="Sichtbarer Text auf der Schaltfläche. Ein Button ist kein T2-Datenfeld — er speichert keinen Wert, sondern löst eine Aktion aus."
                        />
                        <input
                          value={selected.buttonLabel}
                          onChange={(e) =>
                            onUpdateField(selected.id, { buttonLabel: e.target.value })
                          }
                        />
                      </div>
                      <div className="form-row">
                        <FieldHelpLabel
                          htmlFor={`btn-action-${selected.id}`}
                          label="Aktion"
                          help={BUTTON_ACTION_HELP}
                        />
                        <select
                          id={`btn-action-${selected.id}`}
                          value={selected.buttonAction ?? 'none'}
                          onChange={(e) =>
                            onUpdateField(selected.id, {
                              buttonAction: e.target.value as ButtonAction,
                            })
                          }
                        >
                          {BUTTON_ACTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <p className="muted">Wirkt im Modus Ausfüllen. Speichern nur in dieser App.</p>
                      </div>
                    </>
                  )}

                  {selected.type === 'signature' && (
                    <div className="form-row">
                      <FieldHelpLabel
                        label="Signaturtext (Darstellung)"
                        help="Nur visuelle Darstellung im PDF (kein Zertifikat). Typischerweise Name oder Kürzel."
                      />
                      <input
                        value={selected.value}
                        onChange={(e) => onUpdateField(selected.id, { value: e.target.value })}
                        placeholder="Name / Zeichen"
                      />
                    </div>
                  )}

                  <FieldHelpLabel
                    as="h3"
                    label="Identität"
                    help="Name und T2med-Platzhalter für den Export."
                  />
                  <div className="form-row">
                    <FieldHelpLabel
                      label="Feldname"
                      help="Name im PDF, den T2med in der Feldliste anzeigt. Keinen Punkt verwenden: ein Punkt zerlegt das Feld, und Auswahlfelder verschwinden dann. Bekannte Platzhalter setzen den Namen automatisch (z. B. Nachname Patient)."
                    />
                    <input
                      value={selected.name}
                      onChange={(e) => onUpdateField(selected.id, { name: e.target.value })}
                    />
                  </div>
                  <div className="form-row">
                    <FieldHelpLabel
                      label="Platzhalter"
                      help="T2med-Platzhalter für Formular_meta.json neben dem PDF, z. B. ${Patient.nachname}. Beim Tippen erscheinen Favoriten und Katalogtreffer; bekannte Tags setzen den Feldnamen."
                    />
                    <PlaceholderSuggestInput
                      value={selected.placeholder ?? ''}
                      favorites={favorites}
                      onChange={(placeholder, meta) => {
                        const patch: Partial<FormField> = { placeholder }
                        if (meta?.fieldName) {
                          const used = fields
                            .filter((f) => f.id !== selected.id)
                            .map((f) => f.name)
                          patch.name = uniqueFieldName(meta.fieldName, used)
                        }
                        onUpdateField(selected.id, patch)
                      }}
                    />
                  </div>

                  <div className="form-row inline">
                    <div>
                      <FieldHelpLabel
                        label="Typ"
                        help="Feldart: Text, Liste, Checkbox, Radio, Signatur usw."
                      />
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
                      <FieldHelpLabel
                        label="Tab-Reihenfolge"
                        help="Reihenfolge, in der die Tab-Taste zwischen den Feldern springt (kleinere Zahl zuerst)."
                      />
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

                  <FieldHelpLabel
                    as="h3"
                    label="Verhalten"
                    help="Einschränkungen und Darstellungshinweise für den Reader."
                  />
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={selected.required}
                      onChange={(e) =>
                        onUpdateField(selected.id, { required: e.target.checked })
                      }
                    />
                    <FieldHelpLabel
                      as="span"
                      label="Pflichtfeld"
                      help="Feld muss ausgefüllt sein, bevor das Formular als vollständig gilt."
                    />
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={selected.readOnly}
                      onChange={(e) =>
                        onUpdateField(selected.id, { readOnly: e.target.checked })
                      }
                    />
                    <FieldHelpLabel
                      as="span"
                      label="Schreibgeschützt"
                      help="Wert ist sichtbar, aber im Reader nicht editierbar."
                    />
                  </label>
                  {selected.type === 'text' && (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={selected.multiline}
                        onChange={(e) =>
                          onUpdateField(selected.id, { multiline: e.target.checked })
                        }
                      />
                      <FieldHelpLabel
                        as="span"
                        label="Mehrzeilig"
                        help="Erlaubt Zeilenumbrüche im Textfeld."
                      />
                    </label>
                  )}

                  {selected.type === 'text' && (
                    <div className="form-row">
                      <FieldHelpLabel
                        label="Format"
                        help="Hinweisformat für den Inhalt (Zahl, Datum, Prozent). Beeinflusst vor allem die Darstellung/Erwartung."
                      />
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
                  )}

                  {selected.type === 'text' && (
                    <>
                      <FieldHelpLabel
                        as="h3"
                        label="Berechnung"
                        help="Zielfeld aus anderen Textfeldern berechnen. Operator wählen und Quellfelder anhaken. Details unter Hilfe."
                      />
                      <div className="form-row">
                        <FieldHelpLabel
                          label="Operation"
                          help="SUM Summe, AVG Mittel, PRD Produkt, MIN/MAX Extremwerte, SUB erstes Feld minus die übrigen."
                        />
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
                      {selected.calculateOp && (
                        <p className="muted" style={{ marginBottom: 8 }}>
                          Quellfelder (Zahlenwerte) anhaken:
                        </p>
                      )}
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

                  <div className="form-row">
                    <FieldHelpLabel
                      label="Tooltip"
                      help="Hilfetext, den der PDF-Reader anzeigt, wenn man mit der Maus über das Feld fährt."
                    />
                    <input
                      value={selected.tooltip}
                      onChange={(e) => onUpdateField(selected.id, { tooltip: e.target.value })}
                    />
                  </div>

                  {selected.type === 'text' &&
                    (looksLikeIcdField(selected) ||
                      fields.some((f) => f.icdKlartextFieldId)) && (
                      <>
                        {(looksLikeIcdField(selected) || selected.icdKlartextFieldId) && (
                          <>
                            <FieldHelpLabel
                              as="h3"
                              label="ICD-Klartext"
                              help="T2med liefert nur ICD-10-Codes (z. B. F06.3 G). Der Klarname kommt aus dem lokalen App-Katalog und wird in das hier verknüpfte Textfeld geschrieben."
                            />
                            <p className="muted-hint">
                              T2 liefert nur ICD-Codes; der Klarname aus dem App-Katalog wird
                              ins gewählte Textfeld geschrieben.
                            </p>
                            <div className="form-row">
                              <FieldHelpLabel
                                label="Diagnose-Slot"
                                help="T2-Schlüssel 01–04: jedes Feld braucht einen eigenen Schlüssel, sonst füllt T2 dieselbe Diagnose in alle Felder. Beim Druck fragt T2 nacheinander Diagnose 1–4 ab."
                              />
                              <select
                                value={
                                  schluesselToSlot(
                                    getDiagnoseSchluessel(selected.placeholder ?? ''),
                                  ) ?? ''
                                }
                                onChange={(e) => {
                                  const raw = e.target.value
                                  const patch: Partial<FormField> = {}
                                  if (!raw) {
                                    patch.placeholder = setDiagnoseSchluessel(
                                      selected.placeholder ?? '',
                                      'schluessel',
                                    )
                                  } else {
                                    const slot = Number(raw) as DiagnoseSlot
                                    const key = slotToSchluessel(slot)
                                    patch.placeholder = setDiagnoseSchluessel(
                                      selected.placeholder ?? '',
                                      key,
                                    )
                                    if (isGenericDiagnoseTooltip(selected.tooltip)) {
                                      patch.tooltip = diagnoseSlotLabel(slot)
                                    }
                                  }
                                  onUpdateField(selected.id, patch)
                                }}
                              >
                                <option value="">— gemeinsamer Schlüssel —</option>
                                {DIAGNOSE_SLOT_KEYS.map((key, i) => (
                                  <option key={key} value={i + 1}>
                                    {i + 1} (schluessel={key})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <p className="muted-hint">
                              Gleicher Schlüssel = gleiche Diagnose in allen Feldern.
                            </p>
                            <div className="btn-row">
                              <button
                                type="button"
                                className="btn"
                                title="T2med liefert nur ICD-10-Codes (z. B. F06.3 G). Der Klarname kommt aus dem lokalen App-Katalog und wird in das hier verknüpfte Textfeld geschrieben."
                                onClick={() => setIcdLinkOpen((v) => !v)}
                              >
                                Klartext-Feld verknüpfen
                              </button>
                            </div>
                            {(icdLinkOpen || selected.icdKlartextFieldId) && (
                              <div className="form-row">
                                <FieldHelpLabel
                                  label="Ziel-Textfeld"
                                  help="Textfeld, das den Klartext erhält. Die Verknüpfung bleibt in der Sitzung; beim Speichern werden die aufgelösten Klartext-Werte mitgeschrieben."
                                />
                                <select
                                  value={selected.icdKlartextFieldId ?? ''}
                                  onChange={(e) => {
                                    const v = e.target.value
                                    onUpdateField(selected.id, {
                                      icdKlartextFieldId: v ? v : null,
                                    })
                                  }}
                                >
                                  <option value="">— Verknüpfung lösen —</option>
                                  {textFields
                                    .filter((f) => f.id !== selected.id)
                                    .map((f) => (
                                      <option key={f.id} value={f.id}>
                                        {f.name}
                                        {f.placeholder ? ` (${f.placeholder})` : ''}
                                      </option>
                                    ))}
                                </select>
                              </div>
                            )}
                          </>
                        )}
                        {onSyncIcdKlartexte && fields.some((f) => f.icdKlartextFieldId) && (
                          <div className="btn-row" style={{ marginTop: 8 }}>
                            <button
                              type="button"
                              className="btn"
                              onClick={onSyncIcdKlartexte}
                              title="Klarnamen für alle verknüpften ICD-Felder jetzt aus dem Katalog aktualisieren"
                            >
                              Klartexte jetzt aktualisieren
                            </button>
                          </div>
                        )}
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
            ) : (
              <p className="muted-hint">Feld auf dem PDF markieren, um Eigenschaften zu bearbeiten.</p>
            )}

            <CollapsibleSection
              title="Auf dem Formular"
              count={fields.length}
              open={formListOpen}
              onOpenChange={setFormListOpen}
              searchValue={fieldListQuery}
              onSearchChange={fields.length > 0 ? setFieldListQuery : undefined}
              searchPlaceholder="Felder suchen…"
              titleHelp="Liste aller Felder auf dem PDF ein- oder ausklappen"
              empty={fields.length === 0 ? <p className="muted">Noch keine Felder.</p> : undefined}
            >
              <div className="field-list">
                {filteredFormFields.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`field-list-item${selectedIds.includes(f.id) ? ' selected' : ''}`}
                    data-type={f.type}
                    onClick={() => onSelect([f.id])}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      onSelect([f.id])
                      if (window.confirm(`Feld „${f.name}“ löschen?`)) onDeleteSelected()
                    }}
                  >
                    <span className="dot" />
                    <span className="meta">
                      <div className="name">
                        {f.tabOrder}. {f.name}
                        {f.required ? ' *' : ''}
                      </div>
                      <div className="sub">
                        {TYPE_LABEL[f.type] || f.type} · S{f.pageIndex + 1}
                        {f.placeholder ? ` · ${f.placeholder}` : ''}
                        {f.value ? ` · ${f.value}` : ''}
                      </div>
                    </span>
                  </button>
                ))}
                {filteredFormFields.length === 0 && fieldListQuery.trim() && (
                  <p className="muted">Keine Treffer für „{fieldListQuery.trim()}“.</p>
                )}
              </div>
            </CollapsibleSection>
          </>
        )}

        {tab === 'marks' && (
          <>
            <FieldHelpLabel
              as="h3"
              label="Markierungen"
              help="Zeichnungen und Kommentare auf dem PDF (Highlighter, Notizen, Stempel, Pfeile …)."
            />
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
                      <div className="name">{annotationListTitle(a)}</div>
                      <div className="sub">
                        {annotationKindLabel(a)} · S{a.pageIndex + 1}
                        {a.author ? ` · ${a.author}` : ''}
                      </div>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {selectedAnn && (
              <div className="form-grid">
                <p className="muted-hint" style={{ margin: '0 0 4px' }}>
                  Typ: <strong>{annotationKindLabel(selectedAnn)}</strong> · Seite{' '}
                  {selectedAnn.pageIndex + 1}. Ziehen verschiebt, Ecken vergrößern. Notiz und
                  Textbox: klicken und tippen.
                </p>
                <div className="form-row">
                  <FieldHelpLabel
                    label="Farbe"
                    help="Linien- bzw. Rahmenfarbe (Füllung nutzt dieselbe Farbe mit Transparenz)."
                  />
                  <input
                    type="color"
                    value={selectedAnn.color || '#ffe066'}
                    onChange={(e) =>
                      onUpdateAnnotation(selectedAnn.id, { color: e.target.value })
                    }
                  />
                </div>

                {(selectedAnn.type === 'rect' ||
                  selectedAnn.type === 'ellipse' ||
                  selectedAnn.type === 'arrow' ||
                  selectedAnn.type === 'underline' ||
                  selectedAnn.type === 'strike' ||
                  selectedAnn.type === 'ink' ||
                  selectedAnn.type === 'stamp' ||
                  selectedAnn.type === 'highlight') && (
                  <div className="form-row">
                    <FieldHelpLabel
                      label={
                        selectedAnn.type === 'highlight' ? 'Deckkraft' : 'Linienstärke'
                      }
                      help={
                        selectedAnn.type === 'highlight'
                          ? 'Transparenz der Markierung (0 = unsichtbar, 1 = voll).'
                          : 'Strichstärke in Pixeln/Punkten für Linien und Rahmen.'
                      }
                    />
                    {selectedAnn.type === 'highlight' ? (
                      <input
                        type="range"
                        min={0.1}
                        max={0.9}
                        step={0.05}
                        value={selectedAnn.fillOpacity}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnn.id, {
                            fillOpacity: Number(e.target.value),
                          })
                        }
                      />
                    ) : (
                      <input
                        type="number"
                        min={1}
                        max={24}
                        step={0.5}
                        value={selectedAnn.strokeWidth}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnn.id, {
                            strokeWidth: Math.max(1, Number(e.target.value) || 2),
                          })
                        }
                      />
                    )}
                  </div>
                )}

                {(selectedAnn.type === 'rect' || selectedAnn.type === 'ellipse') && (
                  <div className="form-row">
                    <FieldHelpLabel
                      label="Füllung"
                      help="Transparenz der Flächenfüllung (0 = nur Umrandung)."
                    />
                    <input
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.05}
                      value={selectedAnn.fillOpacity}
                      onChange={(e) =>
                        onUpdateAnnotation(selectedAnn.id, {
                          fillOpacity: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                )}

                {selectedAnn.type === 'arrow' && (
                  <div className="form-row">
                    <FieldHelpLabel label="Pfeilspitze" help="Spitze am Zielende der Linie." />
                    <select
                      value={selectedAnn.arrowHead}
                      onChange={(e) =>
                        onUpdateAnnotation(selectedAnn.id, {
                          arrowHead: e.target.value as 'triangle' | 'none',
                        })
                      }
                    >
                      <option value="triangle">Dreieck</option>
                      <option value="none">Ohne Spitze</option>
                    </select>
                  </div>
                )}

                {selectedAnn.type === 'stamp' && (
                  <>
                    <div className="form-row">
                      <FieldHelpLabel
                        label="Stempelart"
                        help="Vordefinierte Beschriftung oder eigener Text."
                      />
                      <select
                        value={selectedAnn.stampKind}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnn.id, {
                            stampKind: e.target.value as typeof selectedAnn.stampKind,
                          })
                        }
                      >
                        {STAMP_KIND_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="muted-hint" style={{ margin: 0 }}>
                      Vorschau: {stampDisplayLabel(selectedAnn)}
                    </p>
                  </>
                )}

                {selectedAnn.type === 'note' && (
                  <div className="form-row">
                    <FieldHelpLabel
                      label="Darstellung"
                      help="Kasten ist eine Notizfläche. Fahne ist eine kompakte Markierung mit Kommentar an der Stelle."
                    />
                    <select
                      value={noteStyleOf(selectedAnn)}
                      onChange={(e) => {
                        const noteStyle = e.target.value === 'flag' ? 'flag' : 'box'
                        const patch: Partial<Annotation> = { noteStyle }
                        const color = (selectedAnn.color || '').toLowerCase()
                        if (noteStyle === 'flag' && color === NOTE_BOX_COLOR) patch.color = NOTE_FLAG_COLOR
                        if (noteStyle === 'box' && color === NOTE_FLAG_COLOR) patch.color = NOTE_BOX_COLOR
                        onUpdateAnnotation(selectedAnn.id, patch)
                      }}
                    >
                      <option value="box">Notizkasten</option>
                      <option value="flag">Fahne</option>
                    </select>
                  </div>
                )}

                {(selectedAnn.type === 'note' ||
                  selectedAnn.type === 'textbox' ||
                  (selectedAnn.type === 'stamp' && selectedAnn.stampKind === 'custom')) && (
                  <div className="form-row">
                    <FieldHelpLabel
                      label="Text"
                      help={
                        selectedAnn.type === 'stamp'
                          ? 'Eigene Stempelbeschriftung.'
                          : selectedAnn.type === 'note' && noteStyleOf(selectedAnn) === 'flag'
                            ? 'Kommentar zur markierten Stelle. Erscheint in der Sprechblase und im gespeicherten PDF.'
                            : 'Notiz- oder Textinhalt auf der Seite. Leer zeigt im Editor den Platzhalter.'
                      }
                    />
                    <textarea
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

        {tab === 'doc' && (
          <>
            <FieldHelpLabel
              as="h3"
              label="Kopf / Fuß / Wasserzeichen"
              help="Beim Speichern werden diese Texte auf alle Seiten gezeichnet (Chrome). Leer lassen = keine Änderung."
            />
            <div className="form-grid">
              <div className="form-row">
                <FieldHelpLabel
                  label="Kopfzeile"
                  help="Text oben auf jeder Seite (wird in den PDF-Inhalt eingebrannt)."
                />
                <input
                  value={meta.headerText}
                  onChange={(e) => onUpdateMeta({ headerText: e.target.value })}
                />
              </div>
              <div className="form-row">
                <FieldHelpLabel
                  label="Fußzeile"
                  help="Text unten auf jeder Seite."
                />
                <input
                  value={meta.footerText}
                  onChange={(e) => onUpdateMeta({ footerText: e.target.value })}
                />
              </div>
              <div className="form-row">
                <FieldHelpLabel
                  label="Wasserzeichen"
                  help="Großer, gedrehter Hinweistext quer über die Seite (z. B. ENTWURF)."
                />
                <input
                  value={meta.watermarkText}
                  onChange={(e) => onUpdateMeta({ watermarkText: e.target.value })}
                />
              </div>
              <div className="form-row">
                <FieldHelpLabel
                  label="Wasserzeichen-Deckkraft"
                  help="Transparenz des Wasserzeichens von 0.05 (sehr blass) bis 0.5."
                />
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
            <FieldHelpLabel
              as="h3"
              label="Tag-Bibliothek"
              help="Eigene Favoriten und T2med-Platzhalter. Suche filtert beide Listen; Platzieren setzt den technischen Tag als Feldname."
            />
            <div className="form-row" style={{ marginBottom: 10 }}>
              <FieldHelpLabel
                label="Suche"
                help="Fuzzy-Suche über Klarname, technischen Tag und Kategorie (z. B. Nachname oder Patient)."
              />
              <input
                type="search"
                value={catalogQuery}
                placeholder="z. B. Nachname, Patient, PLZ…"
                onChange={(e) => setCatalogQuery(e.target.value)}
              />
            </div>
            <div className="btn-row" style={{ marginBottom: 12 }}>
              <button type="button" className="btn" onClick={onImportFavorites}>
                Import
              </button>
              <button type="button" className="btn" onClick={onExportFavorites}>
                Export
              </button>
            </div>

            <FieldHelpLabel
              as="h4"
              label="Eigene Favoriten"
              help="Von Ihnen gespeicherte oder importierte Feldvorlagen."
            />
            {filteredUserFavorites.length === 0 ? (
              <p className="muted-hint">Keine eigenen Favoriten{catalogQuery ? ' für diese Suche' : ''}.</p>
            ) : (
              filteredUserFavorites.map((fav) => {
                const display =
                  fav.label && fav.name
                    ? `${fav.label}{${fav.name.replace(/^\$\{|\}$/g, '')}}`
                    : fav.name
                return (
                  <div key={fav.id} className="fav-item" data-type={fav.type}>
                    <span className="dot" />
                    <div className="grow">
                      <div className="name" title={fav.name}>
                        {display}
                      </div>
                      <div className="sub">{TYPE_LABEL[fav.type] || fav.type}</div>
                    </div>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => onPlaceFavorite(fav)}
                    >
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
                )
              })
            )}

            <FieldHelpLabel
              as="h4"
              label="T2med-Katalog"
              help="Vollständige Platzhalterliste aus T2med (Felder und Funktionen), gegliedert wie in der Platzhalter-PDF."
            />
            {catalogGroups.length === 0 ? (
              <p className="muted-hint">Keine Treffer im T2med-Katalog.</p>
            ) : (
              catalogGroups.map((group, gi) => {
                const showCat =
                  gi === 0 || catalogGroups[gi - 1]!.category !== group.category
                return (
                  <div key={`${group.category}-${group.section}`} className="catalog-group">
                    {showCat && (
                      <div className="catalog-cat">Platzhalter ‚{group.category}‘</div>
                    )}
                    <div className="catalog-section">{group.section}</div>
                    {group.entries.map((entry) => (
                      <div key={entry.name} className="fav-item" data-type="text">
                        <span className="dot" />
                        <div className="grow">
                          <div className="name" title={entry.name}>
                            {catalogDisplayName(entry)}
                          </div>
                          <div className="sub">Textfeld · {group.section}</div>
                        </div>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => onPlaceFavorite(catalogEntryToFavorite(entry))}
                        >
                          Platzieren
                        </button>
                      </div>
                    ))}
                  </div>
                )
              })
            )}
          </>
        )}
      </div>
    </aside>
  )
}
