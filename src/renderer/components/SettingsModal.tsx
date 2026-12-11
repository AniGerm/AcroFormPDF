import { useEffect, useState } from 'react'
import type { AppSettings, UpdateStatus } from '../../shared/types'
import type { IcdCatalogEntry } from '../../shared/icd'
import FieldHelpLabel from './FieldHelpLabel'
import IcdCatalogModal from './IcdCatalogModal'

interface Props {
  open: boolean
  settings: AppSettings
  onClose: () => void
  onSave: (partial: Partial<AppSettings>) => Promise<void>
  onIcdCatalogChange?: (entries: IcdCatalogEntry[]) => void
}

export default function SettingsModal({
  open,
  settings,
  onClose,
  onSave,
  onIcdCatalogChange,
}: Props) {
  const [repo, setRepo] = useState(settings.githubRepo)
  const [checkOnStart, setCheckOnStart] = useState(settings.checkUpdatesOnStart)
  const [darkMode, setDarkMode] = useState(settings.darkMode)
  const [snap, setSnap] = useState(settings.snapToGrid)
  const [grid, setGrid] = useState(settings.gridSize)
  const [author, setAuthor] = useState(settings.authorName)
  const [t2MetaSuffix, setT2MetaSuffix] = useState(settings.t2MetaSuffix || '_meta.json')
  const [showFieldHints, setShowFieldHints] = useState(settings.showFieldHints !== false)
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [icdOpen, setIcdOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    setRepo(settings.githubRepo)
    setCheckOnStart(settings.checkUpdatesOnStart)
    setDarkMode(settings.darkMode)
    setSnap(settings.snapToGrid)
    setGrid(settings.gridSize)
    setAuthor(settings.authorName)
    setT2MetaSuffix(settings.t2MetaSuffix || '_meta.json')
    setShowFieldHints(settings.showFieldHints !== false)
    setError(null)
    void (async () => {
      setVersion(await window.acroform.getVersion())
      setUpdate(await window.acroform.updateStatus())
    })()
  }, [open, settings])

  useEffect(() => {
    if (!open) setIcdOpen(false)
  }, [open])

  if (!open) return null

  async function persist() {
    const suffixRaw = t2MetaSuffix.trim() || '_meta.json'
    await onSave({
      githubRepo: repo.trim(),
      checkUpdatesOnStart: checkOnStart,
      darkMode,
      snapToGrid: snap,
      gridSize: grid,
      authorName: author,
      t2MetaSuffix:
        suffixRaw.startsWith('.') || suffixRaw.startsWith('_') ? suffixRaw : `.${suffixRaw}`,
      showFieldHints,
    })
  }

  async function check() {
    setBusy(true)
    setError(null)
    try {
      await persist()
      const status = await window.acroform.checkUpdate()
      setUpdate(status)
      if (status.error) setError(status.error)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function downloadAndInstall() {
    setBusy(true)
    setError(null)
    try {
      let status = await window.acroform.downloadUpdate()
      setUpdate(status)
      if (status.error) {
        setError(status.error)
        return
      }
      status = await window.acroform.installUpdate()
      setUpdate(status)
      if (status.error) setError(status.error)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h2>Einstellungen</h2>
        <p>Version {version}</p>
        <div className="form-grid">
          <div className="form-row">
            <FieldHelpLabel
              htmlFor="author"
              label="Autor (Notizen / Signatur-Vorschau)"
              help="Name, der bei neuen Notizen und beim Befüllen von Signaturfeldern vorgeschlagen wird."
            />
            <input id="author" value={author} onChange={(e) => setAuthor(e.target.value)} />
          </div>
          <div className="form-row">
            <FieldHelpLabel
              htmlFor="repo"
              label="GitHub-Repository"
              help="owner/repo für Update-Prüfung, z. B. AniGerm/AcroFormPDF."
            />
            <input id="repo" value={repo} onChange={(e) => setRepo(e.target.value)} />
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={checkOnStart}
              onChange={(e) => setCheckOnStart(e.target.checked)}
            />
            <FieldHelpLabel
              as="span"
              label="Beim Start auf Updates prüfen"
              help="Beim Öffnen der App nach einer neueren GitHub-Release-Version suchen."
            />
          </label>
          <label className="check-row">
            <input type="checkbox" checked={darkMode} onChange={(e) => setDarkMode(e.target.checked)} />
            <FieldHelpLabel
              as="span"
              label="Dunkelmodus"
              help="Dunkle Oberflächenfarben für die Benutzeroberfläche."
            />
          </label>
          <label className="check-row">
            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
            <FieldHelpLabel
              as="span"
              label="Einrasten (Raster + Fanglinien)"
              help="Felder am Raster und an Kanten/Mitten anderer Felder ausrichten; gelbe Hilfslinien beim Verschieben."
            />
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={showFieldHints}
              onChange={(e) => setShowFieldHints(e.target.checked)}
            />
            <FieldHelpLabel
              as="span"
              label="Feldnamen als Ausfüllhinweis"
              help="Leere Felder zeigen den Namen hell/kursiv nur im Editor. Beim Speichern und Drucken erscheint der Hinweis nicht im PDF."
            />
          </label>
          <div className="form-row">
            <FieldHelpLabel
              htmlFor="grid"
              label="Rastergröße (pt)"
              help="Abstand des Rasters in PDF-Punkten. Shift+Pfeil verschiebt um diese Schrittweite."
            />
            <input
              id="grid"
              type="number"
              min={2}
              max={64}
              value={grid}
              onChange={(e) => setGrid(Number(e.target.value) || 8)}
            />
          </div>
          <div className="form-row">
            <FieldHelpLabel
              htmlFor="t2-suffix"
              label="T2med-Zuordnungsdatei (Endung)"
              help="Anhang an den PDF-Namen. T2med-Export nutzt Formular_meta.json (Unterstrich). Der Dialog „Zusatzdaten“ filtert typischerweise auf *_meta.json."
            />
            <input
              id="t2-suffix"
              value={t2MetaSuffix}
              placeholder="_meta.json"
              onChange={(e) => setT2MetaSuffix(e.target.value)}
            />
            <p className="muted-hint">
              Beispiel: Formular.pdf → Formular
              {(() => {
                const s = t2MetaSuffix.trim() || '_meta.json'
                return s.startsWith('.') || s.startsWith('_') ? s : `.${s}`
              })()}
            </p>
          </div>

          <FieldHelpLabel
            as="h3"
            label="ICD-10-Katalog"
            help="Lokale Klarnamen für ICD-Codes aus T2med. T2 liefert nur Codes; Klartext kommt aus diesem Katalog."
          />
          <p className="muted-hint">
            T2med füllt ICD-Felder nur mit Codes (z. B. F06.3 G). Klarnamen stammen aus dem
            vollständigen lokalen ICD-10-GM-Katalog (alle Untercodes) und können ins
            verknüpfte Klartext-Feld geschrieben werden.
          </p>
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => setIcdOpen(true)}>
              Katalog öffnen…
            </button>
          </div>
        </div>

        <FieldHelpLabel
          as="h3"
          label="Updates"
          help="Prüft GitHub-Releases und kann das Installationspaket herunterladen."
        />
        {update && <p className="muted">{update.message}</p>}
        {update?.phase === 'downloading' && (
          <div className="update-bar">
            <span style={{ width: `${update.downloadPercent}%` }} />
          </div>
        )}
        {error && <p className="status-pill warn">{error}</p>}

        <div className="btn-row" style={{ marginTop: 16 }}>
          <button type="button" className="btn" disabled={busy} onClick={() => void check()}>
            Auf Updates prüfen
          </button>
          {update?.available && (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void downloadAndInstall()}
            >
              Download & installieren
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              void persist().then(onClose)
            }}
          >
            Fertig
          </button>
        </div>
      </div>
      <IcdCatalogModal
        open={icdOpen}
        onClose={() => setIcdOpen(false)}
        onCatalogChange={onIcdCatalogChange}
      />
    </div>
  )
}
