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
  const [version, setVersion] = useState('')
  const [update, setUpdate] = useState<UpdateStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setRepo(settings.githubRepo)
    setCheckOnStart(settings.checkUpdatesOnStart)
    setError(null)
    void (async () => {
      setVersion(await window.acroform.getVersion())
      setUpdate(await window.acroform.updateStatus())
    })()
  }, [open, settings])

  if (!open) return null

  async function persist() {
    await onSave({ githubRepo: repo.trim(), checkUpdatesOnStart: checkOnStart })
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
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Einstellungen</h2>
        <p>Version {version}</p>

        <div className="form-grid">
          <div className="form-row">
            <label htmlFor="repo">GitHub-Repository (Updates)</label>
            <input
              id="repo"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="AniGerm/AcroFormPDF"
            />
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={checkOnStart}
              onChange={(e) => setCheckOnStart(e.target.checked)}
            />
            Beim Start auf Updates prüfen
          </label>
        </div>

        <h3 className="panel-title" style={{ marginTop: 18 }}>
          Updates
        </h3>
        {update && (
          <div>
            <p className="muted" style={{ margin: '0 0 8px' }}>
              {update.message ||
                (update.available
                  ? `Version ${update.latestVersion} verfügbar`
                  : 'Kein Update')}
            </p>
            {update.phase === 'downloading' && (
              <div className="update-bar">
                <span style={{ width: `${update.downloadPercent}%` }} />
              </div>
            )}
            {update.available && update.latestVersion && (
              <span className="status-pill">Neu: v{update.latestVersion}</span>
            )}
          </div>
        )}
        {error && (
          <p className="status-pill warn" style={{ marginTop: 8 }}>
            {error}
          </p>
        )}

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
