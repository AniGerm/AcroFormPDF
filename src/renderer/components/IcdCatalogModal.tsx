import { useEffect, useMemo, useState } from 'react'
import type { IcdCatalogEntry } from '../../shared/icd'
import FieldHelpLabel from './FieldHelpLabel'

interface Props {
  open: boolean
  onClose: () => void
  onCatalogChange?: (entries: IcdCatalogEntry[]) => void
}

export default function IcdCatalogModal({ open, onClose, onCatalogChange }: Props) {
  const [entries, setEntries] = useState<IcdCatalogEntry[]>([])
  const [query, setQuery] = useState('')
  const [editCode, setEditCode] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [addCode, setAddCode] = useState('')
  const [addLabel, setAddLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setEditCode(null)
    setAddCode('')
    setAddLabel('')
    setError(null)
    void (async () => {
      try {
        const list = await window.acroform.getIcdCatalog()
        setEntries(list)
        onCatalogChange?.(list)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [open, onCatalogChange])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return entries
    return entries.filter(
      (e) =>
        e.code.toLowerCase().includes(q) || e.label.toLowerCase().includes(q),
    )
  }, [entries, query])

  async function applyList(list: IcdCatalogEntry[]) {
    setEntries(list)
    onCatalogChange?.(list)
  }

  async function saveEdit() {
    if (!editCode) return
    setBusy(true)
    setError(null)
    try {
      const list = await window.acroform.saveIcdOverride(editCode, editLabel)
      await applyList(list)
      setEditCode(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function resetOverride(code: string) {
    setBusy(true)
    setError(null)
    try {
      const list = await window.acroform.deleteIcdOverride(code)
      await applyList(list)
      if (editCode === code) setEditCode(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function addEntry() {
    const code = addCode.trim()
    const label = addLabel.trim()
    if (!code || !label) {
      setError('Code und Klarname sind erforderlich.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const list = await window.acroform.addIcdEntry(code, label)
      await applyList(list)
      setAddCode('')
      setAddLabel('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
        <h2>ICD-10-Katalog</h2>
        <p className="muted">
          Vollständiges ICD-10-GM (Systematik, inkl. aller 3-/4-/5-stelligen Kodes). Eigene
          Codes und umbenannte Einträge werden lokal in den App-Daten gespeichert (kein
          Netz-Download zur Laufzeit).
        </p>
        <p className="muted-hint">
          {entries.length.toLocaleString('de-DE')} Einträge geladen
          {entries.filter((e) => e.custom || e.overridden).length
            ? ` · ${entries.filter((e) => e.custom || e.overridden).length} lokal angepasst`
            : ''}
        </p>

        <div className="form-row">
          <FieldHelpLabel
            htmlFor="icd-search"
            label="Suche"
            help="Filtert nach Code oder Klarname."
          />
          <input
            id="icd-search"
            value={query}
            placeholder="z. B. F06.3 oder Depression…"
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div
          className="icd-catalog-list"
          style={{
            maxHeight: 320,
            overflow: 'auto',
            border: '1px solid var(--border, #ccc)',
            borderRadius: 6,
            marginTop: 8,
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '6px 8px', width: 88 }}>Code</th>
                <th style={{ textAlign: 'left', padding: '6px 8px' }}>Klarname</th>
                <th style={{ width: 100 }} />
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 200).map((e) => (
                <tr key={e.code} style={{ borderTop: '1px solid var(--border, #eee)' }}>
                  <td style={{ padding: '4px 8px', fontFamily: 'monospace' }}>
                    {e.code}
                    {e.custom ? (
                      <span className="muted" title="Eigener Eintrag">
                        {' '}
                        *
                      </span>
                    ) : e.overridden ? (
                      <span className="muted" title="Umbenannt">
                        {' '}
                        ✎
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: '4px 8px' }}>
                    {editCode === e.code ? (
                      <input
                        value={editLabel}
                        onChange={(ev) => setEditLabel(ev.target.value)}
                        style={{ width: '100%' }}
                        autoFocus
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter') void saveEdit()
                          if (ev.key === 'Escape') setEditCode(null)
                        }}
                      />
                    ) : (
                      e.label
                    )}
                  </td>
                  <td style={{ padding: '4px 8px', whiteSpace: 'nowrap' }}>
                    {editCode === e.code ? (
                      <>
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => void saveEdit()}
                        >
                          OK
                        </button>{' '}
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => setEditCode(null)}
                        >
                          Abbruch
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => {
                            setEditCode(e.code)
                            setEditLabel(e.label)
                          }}
                        >
                          Bearbeiten
                        </button>
                        {(e.custom || e.overridden) && (
                          <>
                            {' '}
                            <button
                              type="button"
                              className="btn"
                              disabled={busy}
                              onClick={() => void resetOverride(e.code)}
                              title={
                                e.custom
                                  ? 'Eigenen Eintrag entfernen'
                                  : 'Original-Klarname wiederherstellen'
                              }
                            >
                              Reset
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ padding: 12 }} className="muted">
                    Keine Treffer.
                  </td>
                </tr>
              )}
              {filtered.length > 200 && (
                <tr>
                  <td colSpan={3} style={{ padding: 8 }} className="muted">
                    Zeige 200 von {filtered.length} — Suche verfeinern.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <FieldHelpLabel
          as="h3"
          label="Eintrag hinzufügen"
          help="Eigene Codes (z. B. Praxis-Sondercodes) lokal ergänzen."
        />
        <div className="form-row inline">
          <div>
            <label htmlFor="icd-add-code">Code</label>
            <input
              id="icd-add-code"
              value={addCode}
              placeholder="F99.9"
              onChange={(e) => setAddCode(e.target.value)}
            />
          </div>
          <div style={{ flex: 1 }}>
            <label htmlFor="icd-add-label">Klarname</label>
            <input
              id="icd-add-label"
              value={addLabel}
              placeholder="Beschreibung…"
              onChange={(e) => setAddLabel(e.target.value)}
            />
          </div>
        </div>
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void addEntry()}
          >
            Hinzufügen
          </button>
        </div>

        {error && <p className="status-pill warn">{error}</p>}

        <div className="btn-row" style={{ marginTop: 16 }}>
          <button type="button" className="btn primary" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </div>
  )
}
