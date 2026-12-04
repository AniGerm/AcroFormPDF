import { useCallback, useEffect, useMemo, useState } from 'react'
import Toolbar from './components/Toolbar'
import PdfCanvas from './components/PdfCanvas'
import Sidebar from './components/Sidebar'
import SettingsModal from './components/SettingsModal'
import { extractFields, getPageSizes, writeDocument } from './lib/formIo'
import {
  DEFAULT_SETTINGS,
  fieldsToCsv,
  type Annotation,
  type AppSettings,
  type FavoriteField,
  type FormField,
  type MenuAction,
  type PageSize,
  type ToolMode,
} from '../shared/types'

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [pdfPath, setPdfPath] = useState<string | null>(null)
  const [pdfData, setPdfData] = useState<ArrayBuffer | null>(null)
  const [pageSizes, setPageSizes] = useState<PageSize[]>([])
  const [fields, setFields] = useState<FormField[]>([])
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null)
  const [tool, setTool] = useState<ToolMode>('select')
  const [zoom, setZoom] = useState(1.15)
  const [dirty, setDirty] = useState(false)
  const [sidebarTab, setSidebarTab] = useState<'fields' | 'favorites' | 'marks'>('fields')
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
      setAnnotations([])
      setSelectedIds([])
      setSelectedAnnotationId(null)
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

  const changeAnnotations = useCallback((next: Annotation[]) => {
    setAnnotations(next)
    setDirty(true)
  }, [])

  const updateField = useCallback((id: string, patch: Partial<FormField>) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
    setDirty(true)
  }, [])

  const updateAnnotation = useCallback((id: string, patch: Partial<Annotation>) => {
    setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
    setDirty(true)
  }, [])

  const deleteSelected = useCallback(() => {
    if (selectedAnnotationId) {
      setAnnotations((prev) => prev.filter((a) => a.id !== selectedAnnotationId))
      setSelectedAnnotationId(null)
      setDirty(true)
      return
    }
    if (selectedIds.length) {
      setFields((prev) => prev.filter((f) => !selectedIds.includes(f.id)))
      setSelectedIds([])
      setDirty(true)
    }
  }, [selectedAnnotationId, selectedIds])

  const buildPdfBytes = useCallback(async () => {
    if (!pdfData) return null
    const bytes = await writeDocument(pdfData.slice(0), fields, annotations)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  }, [pdfData, fields, annotations])

  const save = useCallback(
    async (saveAs: boolean) => {
      if (!pdfData) return
      setBusy(true)
      setError(null)
      try {
        const buffer = await buildPdfBytes()
        if (!buffer) return
        let path = pdfPath
        if (saveAs || !path) {
          path = await window.acroform.savePdfDialog(fileName || 'formular.pdf', buffer)
        } else {
          path = await window.acroform.savePdf(path, buffer)
        }
        if (!path) return
        setPdfPath(path)
        const fresh = buffer.slice(0)
        setPdfData(fresh)
        setPageSizes(await getPageSizes(fresh))
        // Annotations are baked into page content on save — clear overlay
        // so the next save does not redraw them a second time.
        setAnnotations([])
        setSelectedAnnotationId(null)
        // Re-extract fields (values persist in the PDF)
        try {
          setFields(await extractFields(fresh))
        } catch {
          /* keep editor fields */
        }
        setDirty(false)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
      }
    },
    [buildPdfBytes, fileName, pdfData, pdfPath],
  )

  const printPdf = useCallback(async () => {
    if (!pdfData) return
    setBusy(true)
    setError(null)
    try {
      const buffer = await buildPdfBytes()
      if (!buffer) return
      await window.acroform.printPdf(buffer)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [buildPdfBytes, pdfData])

  const exportFieldsJson = useCallback(async () => {
    const base = (fileName || 'formular').replace(/\.pdf$/i, '')
    await window.acroform.exportTextDialog(
      `${base}-felder.json`,
      JSON.stringify(fields, null, 2),
      'json',
    )
  }, [fields, fileName])

  const exportFieldsCsv = useCallback(async () => {
    const base = (fileName || 'formular').replace(/\.pdf$/i, '')
    await window.acroform.exportTextDialog(`${base}-felder.csv`, fieldsToCsv(fields), 'csv')
  }, [fields, fileName])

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
      value: '',
      checked: false,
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

  const handleMenu = useCallback(
    (action: MenuAction) => {
      switch (action) {
        case 'open':
          void openPdf()
          break
        case 'save':
          void save(false)
          break
        case 'save-as':
          void save(true)
          break
        case 'print':
          void printPdf()
          break
        case 'export-fields-json':
          void exportFieldsJson()
          break
        case 'export-fields-csv':
          void exportFieldsCsv()
          break
        case 'export-favorites':
          void exportFavorites()
          break
        case 'import-favorites':
          void importFavorites()
          break
        case 'settings':
        case 'check-updates':
          setSettingsOpen(true)
          break
        case 'reveal':
          if (pdfPath) void window.acroform.revealInFolder(pdfPath)
          break
        case 'zoom-in':
          setZoom((z) => Math.min(3, Math.round((z + 0.1) * 10) / 10))
          break
        case 'zoom-out':
          setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 10) / 10))
          break
        case 'zoom-reset':
          setZoom(1.15)
          break
        case 'delete-selected':
          deleteSelected()
          break
        default:
          break
      }
    },
    [
      deleteSelected,
      exportFieldsCsv,
      exportFieldsJson,
      favorites,
      openPdf,
      pdfPath,
      printPdf,
      save,
    ],
  )

  useEffect(() => {
    return window.acroform.onMenuAction(handleMenu)
  }, [handleMenu])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
        if (selectedIds.length || selectedAnnotationId) {
          e.preventDefault()
          deleteSelected()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedIds, selectedAnnotationId, deleteSelected])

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
        onPrint={() => void printPdf()}
        onTool={setTool}
        onZoom={setZoom}
        onSettings={() => setSettingsOpen(true)}
        onExportJson={() => void exportFieldsJson()}
        onExportCsv={() => void exportFieldsCsv()}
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
                PDF öffnen, Felder und Markierungen setzen, Tags für T2med vergeben und direkt
                testweise befüllen.
              </p>
              <div className="btn-row" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn primary" onClick={() => void openPdf()}>
                  PDF öffnen
                </button>
              </div>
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
              {tool === 'fill' && (
                <div style={{ marginBottom: 12 }}>
                  <span className="status-pill">
                    Befüllen: Klick auf Feld — Text/Liste tippen, Check/Radio umschalten
                  </span>
                </div>
              )}
              <PdfCanvas
                data={pdfData}
                pageSizes={pageSizes}
                fields={fields}
                annotations={annotations}
                selectedIds={selectedIds}
                selectedAnnotationId={selectedAnnotationId}
                tool={tool}
                zoom={zoom}
                onSelect={setSelectedIds}
                onSelectAnnotation={setSelectedAnnotationId}
                onChangeFields={changeFields}
                onChangeAnnotations={changeAnnotations}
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
          annotations={annotations}
          selectedIds={selectedIds}
          selectedAnnotationId={selectedAnnotationId}
          onSelect={setSelectedIds}
          onSelectAnnotation={setSelectedAnnotationId}
          onUpdateField={updateField}
          onUpdateAnnotation={updateAnnotation}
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
