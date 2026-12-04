import { useEffect, useState } from 'react'
import type { AppSettings, UpdateStatus } from '../../shared/types'

interface Props {
  open: boolean
  settings: AppSettings
  onClose: () => void
  onSave: (partial: Partial<AppSettings>) => Promise<void>
}

export default function SettingsModal({ open, settings, onClose, onSave }: Props) {
  const [repo, setRepo] = useState(settings.githubRepo)
  const [checkOnStart, setCheckOnStart] = useState(settings.checkUpdatesOnStart)
  const [darkMode, setDarkMode] = useState(settings.darkMode)
  const [snap, setSnap] = useState(settings.snapToGrid)
  const [grid, setGrid] = useState(settings.gridSize)
  const [author, setAuthor] = useState(settings.authorName)
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setRepo(settings.githubRepo)
    setCheckOnStart(settings.checkUpdatesOnStart)
    setDarkMode(settings.darkMode)
    setSnap(settings.snapToGrid)
    setGrid(settings.gridSize)
    setAuthor(settings.authorName)
    setError(null)
    void (async () => {
      setVersion(await window.acroform.getVersion())
      setUpdate(await window.acroform.updateStatus())
    })()
  }, [open, settings])

  if (!open) return null

  async function persist() {
    await onSave({
      githubRepo: repo.trim(),
      checkUpdatesOnStart: checkOnStart,
      darkMode,
      snapToGrid: snap,
      gridSize: grid,
      authorName: author,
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
            <label htmlFor="author">Autor (Notizen / Signatur-Vorschau)</label>
            <input id="author" value={author} onChange={(e) => setAuthor(e.target.value)} />
          </div>
          <div className="form-row">
            <label htmlFor="repo">GitHub-Repository</label>
            <input id="repo" value={repo} onChange={(e) => setRepo(e.target.value)} />
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={checkOnStart}
              onChange={(e) => setCheckOnStart(e.target.checked)}
            />
            Beim Start auf Updates prüfen
          </label>
          <label className="check-row">
            <input type="checkbox" checked={darkMode} onChange={(e) => setDarkMode(e.target.checked)} />
            Dunkelmodus
          </label>
          <label className="check-row">
            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
            Am Raster einrasten
          </label>
          <div className="form-row">
            <label htmlFor="grid">Rastergröße (pt)</label>
            <input
              id="grid"
              type="number"
              min={2}
              max={64}
              value={grid}
              onChange={(e) => setGrid(Number(e.target.value) || 8)}
            />
          </div>
        </div>

        <h3 className="panel-title" style={{ marginTop: 18 }}>
          Updates
        </h3>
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
    </div>
  )
}
