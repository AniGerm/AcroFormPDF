import { useCallback, useEffect, useMemo, useState } from 'react'
import Toolbar from './components/Toolbar'
import PdfCanvas from './components/PdfCanvas'
import Sidebar from './components/Sidebar'
import SettingsModal from './components/SettingsModal'
import { extractFields, getPageSizes, writeFields } from './lib/formIo'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type FavoriteField,
  type FormField,
  type PageSize,
  type ToolMode,
} from '../shared/types'

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [pdfPath, setPdfPath] = useState<string | null>(null)
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null)
  const [pageSizes, setPageSizes] = useState<PageSize[]>([])
  const [fields, setFields] = useState<FormField[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [tool, setTool] = useState<ToolMode>('select')
  const [zoom, setZoom] = useState(1.15)
  const [dirty, setDirty] = useState(false)
  const [sidebarTab, setSidebarTab] = useState<'fields' | 'favorites'>('fields')
  const [favorites, setFavorites] = useState<FavoriteField[]>([])
  const [pendingFavorite, setPendingFavorite] = useState<FormField | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fileName = useMemo(() => {
    if (!pdfPath) return null
    return pdfPath.split(/[/\\]/).pop() ?? pdfPath
  }, [pdfPath])

  useEffect(() => {
    void (async () => {
      const s = await window.acroform.getSettings()
      setSettings(s)
      setZoom(s.lastZoom || 1.15)
      setFavorites(await window.acroform.getFavorites())
      if (s.checkUpdatesOnStart) {
        void window.acroform.checkUpdate().catch(() => undefined)
      }
    })()
  }, [])

  const loadPdf = useCallback(async (path: string, data: ArrayBuffer) => {
    setBusy(true)
    setError(null)
    try {
      const copy = data.slice(0)
      const sizes = await getPageSizes(copy)
      const extracted = await extractFields(copy)
      setPdfPath(path)
      setPdfData(copy)
      setPageSizes(sizes)
      setFields(extracted)
      setSelectedIds([])
      setDirty(false)
      setTool('select')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [])

  const openPdf = useCallback(async () => {
    const result = await window.acroform.openPdfDialog()
    if (!result) return
    await loadPdf(result.path, result.data)
  }, [loadPdf])

  const changeFields = useCallback((next: FormField[]) => {
    setFields(next)
    setDirty(true)
  }, [])

  const updateField = useCallback((id: string, patch: Partial<FormField>) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
    setDirty(true)
  }, [])

  const deleteSelected = useCallback(() => {
    setFields((prev) => prev.filter((f) => !selectedIds.includes(f.id)))
    setSelectedIds([])
    setDirty(true)
  }, [selectedIds])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
        if (selectedIds.length) {
          e.preventDefault()
          deleteSelected()
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        void save(false)
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'o') {
        e.preventDefault()
        void openPdf()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, deleteSelected, openPdf, pdfData, fields, pdfPath])

  async function save(saveAs: boolean) {
    if (!pdfData) return
    setBusy(true)
    setError(null)
    try {
      const bytes = await writeFields(pdfData.slice(0), fields)
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer
      let path = pdfPath
      if (saveAs || !path) {
        path = await window.acroform.savePdfDialog(fileName || 'formular.pdf', buffer)
      } else {
        path = await window.acroform.savePdf(path, buffer)
      }
      if (!path) return
      setPdfPath(path)
      // Reload from saved bytes so subsequent edits are based on new file
      const fresh = buffer.slice(0)
      setPdfData(fresh)
      setPageSizes(await getPageSizes(fresh))
      setDirty(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function persistFavorites(next: FavoriteField[]) {
    setFavorites(next)
    await window.acroform.saveFavorites(next)
  }

  function placeFavorite(fav: FavoriteField) {
    setTool('select')
    setPendingFavorite({
      id: fav.id,
      name: fav.name,
      type: fav.type,
      pageIndex: 0,
      rect: { x: 0, y: 0, width: 0, height: 0 },
      fontSize: fav.fontSize,
      fontFamily: fav.fontFamily,
      align: fav.align,
      multiline: fav.multiline,
      options: [...fav.options],
      radioGroup: fav.radioGroup,
      exportValue: fav.exportValue,
      calculateFrom: [],
      calculateOp: null,
      calculateScript: null,
    })
    setSidebarTab('fields')
  }

  async function exportFavorites() {
    await window.acroform.exportFavoritesDialog(favorites)
  }

  async function importFavorites() {
    const imported = await window.acroform.importFavoritesDialog()
    if (!imported) return
    const merged = [...imported, ...favorites]
    const seen = new Set<string>()
    const unique: FavoriteField[] = []
    for (const f of merged) {
      const key = `${f.type}:${f.name}`
      if (seen.has(key)) continue
      seen.add(key)
      unique.push(f)
    }
    await persistFavorites(unique)
  }

  async function saveSettings(partial: Partial<AppSettings>) {
    const next = await window.acroform.saveSettings(partial)
    setSettings(next)
  }

  useEffect(() => {
    void window.acroform.saveSettings({ lastZoom: zoom })
  }, [zoom])

  return (
    <div className="app">
      <Toolbar
        fileName={fileName}
        dirty={dirty}
        tool={tool}
        zoom={zoom}
        canSave={!!pdfData}
        onOpen={() => void openPdf()}
        onSave={() => void save(false)}
        onSaveAs={() => void save(true)}
        onTool={setTool}
        onZoom={setZoom}
        onSettings={() => setSettingsOpen(true)}
      />

      <div className="workspace">
        <main className="canvas-pane">
          {!pdfData && (
            <div className="empty-state">
              <div className="brand-mark" style={{ width: 48, height: 48, fontSize: 18 }}>
                AF
              </div>
              <h1>AcroForm PDF</h1>
              <p>
                PDF öffnen, Felder platzieren und mit Tags versehen – bereit für die
                automatische Befüllung z. B. mit T2med.
              </p>
              <button type="button" className="btn primary" onClick={() => void openPdf()}>
                PDF öffnen
              </button>
              {busy && <p className="muted">Lade…</p>}
              {error && <p className="status-pill warn">{error}</p>}
            </div>
          )}

          {pdfData && (
            <>
              {error && (
                <div style={{ marginBottom: 12 }}>
                  <span className="status-pill warn">{error}</span>
                </div>
              )}
              {pendingFavorite && (
                <div style={{ marginBottom: 12 }}>
                  <span className="status-pill">
                    Favorit „{pendingFavorite.name}“: auf die Seite klicken zum Platzieren
                  </span>
                </div>
              )}
              <PdfCanvas
                data={pdfData}
                pageSizes={pageSizes}
                fields={fields}
                selectedIds={selectedIds}
                tool={tool}
                zoom={zoom}
                onSelect={(ids) => setSelectedIds(ids)}
                onChangeFields={changeFields}
                onPlaceFavorite={pendingFavorite}
                consumePlaceFavorite={() => setPendingFavorite(null)}
              />
            </>
          )}
        </main>

        <Sidebar
          tab={sidebarTab}
          onTab={setSidebarTab}
          fields={fields}
          selectedIds={selectedIds}
          onSelect={setSelectedIds}
          onUpdateField={updateField}
          onDeleteSelected={deleteSelected}
          favorites={favorites}
          onFavoritesChange={(f) => void persistFavorites(f)}
          onPlaceFavorite={placeFavorite}
          onExportFavorites={() => void exportFavorites()}
          onImportFavorites={() => void importFavorites()}
        />
      </div>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={saveSettings}
      />
    </div>
  )
}
