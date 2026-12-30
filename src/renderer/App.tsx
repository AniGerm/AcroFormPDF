import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import * as pdfjs from 'pdfjs-dist'
import Toolbar from './components/Toolbar'
import PdfCanvas from './components/PdfCanvas'
import Sidebar from './components/Sidebar'
import SettingsModal from './components/SettingsModal'
import DocTabs from './components/DocTabs'
import NavPanel from './components/NavPanel'
import PanelSplitter from './components/PanelSplitter'
import ShortcutsModal from './components/ShortcutsModal'
import SaveOptionsModal from './components/SaveOptionsModal'
import {
  extractFields,
  evaluateCalculations,
  getPageSizes,
  resetFormValues,
  writeDocument,
} from './lib/formIo'
import {
  acroformSidecarJson,
  applyAcroformSidecar,
  applyT2MetaToFields,
  legacyAcroformFromMetaRaw,
  normalizeFieldsForPdf,
  parseAcroformSidecarJson,
  parseT2MetaJson,
  t2MetaDocument,
  t2MetaJson,
  t2MetaSuggestedName,
  type SaveExportMode,
} from './lib/t2Mapping'
import { prepareIcdFieldsAfterLoad } from './lib/t2Diagnosen'
import {
  applyValuesToFields,
  fieldsToFdf,
  fieldsToXfdf,
  parseFieldValues,
} from './lib/fdf'
import {
  deletePages,
  extractPages,
  flattenForm,
  insertBlankPage,
  mergePdfs,
  exportPdfALight,
  rotatePages,
} from './lib/documentOps'
import { HistoryStack } from './lib/history'
import { searchPdf } from './lib/search'
import { extractBookmarks } from './lib/outlines'
import { PdfPasswordError, preparePdfBytes } from './lib/pdfDecrypt'
import { canvasOutputScale } from './lib/pdfjsClient'
import { isCheckboxMark } from './lib/pageGeometry'
import { createFillDemo } from './lib/demoForm'
import {
  catalogToLabelMap,
  syncIcdKlartexte,
} from './lib/icdCatalog'
import type { IcdCatalogEntry } from '../shared/icd'
import {
  createDocId,
  createFieldId,
  DEFAULT_DOC_META,
  DEFAULT_FIELD,
  DEFAULT_SETTINGS,
  defaultFieldName,
  fieldsToCsv,
  type Annotation,
  type AppSettings,
  type BookmarkItem,
  type DocumentMeta,
  type FavoriteField,
  type FormField,
  type MenuAction,
  type PageSize,
  type PdfRect,
  type SearchHit,
  type ToolMode,
} from '../shared/types'

interface DocTab {
  id: string
  path: string | null
  name: string
  data: ArrayBuffer
  pageSizes: PageSize[]
  fields: FormField[]
  annotations: Annotation[]
  meta: DocumentMeta
  dirty: boolean
  /** Epoch ms of last successful save; null = never saved in this session. */
  lastSavedAt: number | null
  viewRotation: 0 | 90 | 180 | 270
  history: HistoryStack
  clipboard: FormField[] | null
}

/** Compare PDF paths across / vs \\ and trailing slash noise. */
function sameDocPath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const norm = (p: string) =>
    p
      .trim()
      .replace(/\\/g, '/')
      .replace(/\/+/g, '/')
      .replace(/\/$/, '')
      .toLowerCase()
  return norm(a) === norm(b)
}

function fileTitle(path: string | null, fallback = 'Unbenannt.pdf') {
  if (!path) return fallback
  return path.split(/[/\\]/).pop() || fallback
}

const NAV_WIDTH_KEY = 'acroform.navWidth'
const SIDEBAR_WIDTH_KEY = 'acroform.sidebarWidth'
const NAV_WIDTH_DEFAULT = 220
const SIDEBAR_WIDTH_DEFAULT = 320
const NAV_WIDTH_MIN = 160
const NAV_WIDTH_MAX = 420
const SIDEBAR_WIDTH_MIN = 240
const SIDEBAR_WIDTH_MAX = 560
const PANEL_RAIL = 40

function readStoredWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key))
    if (!Number.isFinite(raw)) return fallback
    return Math.min(max, Math.max(min, Math.round(raw)))
  } catch {
    return fallback
  }
}

async function openablePdfBytes(data: ArrayBuffer): Promise<ArrayBuffer> {
  try {
    return await preparePdfBytes(data)
  } catch (err) {
    if (!(err instanceof PdfPasswordError)) throw err
    const password = window.prompt('Dieses PDF ist passwortgeschützt. Bitte Passwort eingeben:')
    if (password == null) throw new Error('Öffnen abgebrochen: Passwort fehlt.')
    return await preparePdfBytes(data, password)
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [tabs, setTabs] = useState<DocTab[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId
  const pendingQuitRef = useRef(true)
  const beforeCloseBusyRef = useRef(false)
  const [tool, setTool] = useState<ToolMode>('fill')
  const [zoom, setZoom] = useState(1.15)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null)
  const [pendingFavorite, setPendingFavorite] = useState<FormField | null>(null)
  const [sidebarTab, setSidebarTab] = useState<'fields' | 'marks' | 'favorites' | 'doc'>('fields')

  /** Canvas/list selection: open matching sidebar tab and release editor focus so Entf works. */
  const blurSidebarEditor = useCallback(() => {
    const el = document.activeElement
    if (el instanceof HTMLElement && el.closest('.sidebar')) el.blur()
  }, [])
  const selectFields = useCallback(
    (ids: string[]) => {
      setSelectedIds(ids)
      if (ids.length > 0) {
        setSidebarTab('fields')
        blurSidebarEditor()
      }
    },
    [blurSidebarEditor],
  )
  const selectAnnotation = useCallback(
    (id: string | null) => {
      setSelectedAnnotationId(id)
      if (id) {
        setSidebarTab('marks')
        blurSidebarEditor()
      }
    },
    [blurSidebarEditor],
  )
  const [favorites, setFavorites] = useState<FavoriteField[]>([])
  const [icdLabelMap, setIcdLabelMap] = useState<Record<string, string>>({})
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [savePrompt, setSavePrompt] = useState<{
    saveAs: boolean
    afterSave?: 'close-tab' | 'quit'
    closeTabId?: string
  } | null>(null)
  const [navOpen, setNavOpen] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [navWidth, setNavWidth] = useState(() =>
    readStoredWidth(NAV_WIDTH_KEY, NAV_WIDTH_DEFAULT, NAV_WIDTH_MIN, NAV_WIDTH_MAX),
  )
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readStoredWidth(SIDEBAR_WIDTH_KEY, SIDEBAR_WIDTH_DEFAULT, SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchHits, setSearchHits] = useState<SearchHit[]>([])
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1)
  const [lastSearchedQuery, setLastSearchedQuery] = useState('')
  const searchQueryRef = useRef(searchQuery)
  const searchHitsRef = useRef(searchHits)
  const activeSearchIndexRef = useRef(activeSearchIndex)
  const lastSearchedQueryRef = useRef(lastSearchedQuery)
  searchQueryRef.current = searchQuery
  searchHitsRef.current = searchHits
  activeSearchIndexRef.current = activeSearchIndex
  lastSearchedQueryRef.current = lastSearchedQuery
  const [thumbnails, setThumbnails] = useState<(string | null)[]>([])
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([])
  const [currentPage, setCurrentPage] = useState(0)
  const [scrollToPage, setScrollToPage] = useState<number | null>(null)
  const [viewportSlices, setViewportSlices] = useState<
    { pageIndex: number; topRatio: number; bottomRatio: number }[]
  >([])
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [analyzeRequestId, setAnalyzeRequestId] = useState(0)
  const [fieldSuggestions, setFieldSuggestions] = useState<
    { pageIndex: number; rect: PdfRect }[]
  >([])
  const findFocusRef = useRef(false)
  const lastEditShortcutAt = useRef(0)

  const active = useMemo(() => tabs.find((t) => t.id === activeId) ?? null, [tabs, activeId])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.darkMode ? 'dark' : 'light'
  }, [settings.darkMode])

  useEffect(() => {
    void (async () => {
      const s = await window.acroform.getSettings()
      setSettings(s)
      setZoom(s.lastZoom || 1.15)
      setFavorites(await window.acroform.getFavorites())
      if (s.checkUpdatesOnStart) void window.acroform.checkUpdate().catch(() => undefined)
    })()
  }, [])

  useEffect(() => {
    let cancelled = false
    const loadCatalog = () => {
      void window.acroform
        .getIcdCatalog()
        .then((entries) => {
          if (cancelled) return
          const map = catalogToLabelMap(entries)
          setIcdLabelMap(map)
          setTabs((prev) =>
            prev.map((t) => {
              if (!t.fields.some((f) => f.icdKlartextFieldId)) return t
              return {
                ...t,
                fields: evaluateCalculations(
                  syncIcdKlartexte(prepareIcdFieldsAfterLoad(t.fields), map),
                ),
              }
            }),
          )
        })
        .catch(() => undefined)
    }
    const idle = window.setTimeout(loadCatalog, 0)
    return () => {
      cancelled = true
      window.clearTimeout(idle)
    }
  }, [])

  const fillMode = tool === 'fill'
  useEffect(() => {
    setSidebarOpen(!fillMode)
  }, [fillMode])

  useEffect(() => {
    try {
      localStorage.setItem(NAV_WIDTH_KEY, String(navWidth))
    } catch {
      /* ignore */
    }
  }, [navWidth])

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth))
    } catch {
      /* ignore */
    }
  }, [sidebarWidth])

  const withIcdSync = useCallback(
    (fields: FormField[]) =>
      evaluateCalculations(
        syncIcdKlartexte(prepareIcdFieldsAfterLoad(fields), icdLabelMap),
      ),
    [icdLabelMap],
  )

  const patchActive = useCallback(
    (fn: (doc: DocTab) => DocTab, pushHistory = true) => {
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== activeId) return t
          if (pushHistory) {
            t.history.push({
              fields: t.fields,
              annotations: t.annotations,
              meta: t.meta,
              pageOrder: null,
            })
          }
          const next = fn(t)
          setCanUndo(next.history.canUndo)
          setCanRedo(next.history.canRedo)
          return next
        }),
      )
    },
    [activeId],
  )

  const refreshIcdCatalog = useCallback(
    (entries: IcdCatalogEntry[]) => {
      const map = catalogToLabelMap(entries)
      setIcdLabelMap(map)
      patchActive((t) => {
        if (!t.fields.some((f) => f.icdKlartextFieldId)) return t
        return {
          ...t,
          fields: evaluateCalculations(syncIcdKlartexte(t.fields, map)),
          dirty: true,
        }
      }, false)
    },
    [patchActive],
  )

  const openPdfEntries = useCallback(
    async (entries: { path: string; data: ArrayBuffer }[]) => {
      if (!entries.length) return
      setBusy(true)
      setError(null)
      try {
        const loaded: DocTab[] = []
        const extractErrors: string[] = []
        for (const file of entries) {
          const copy = await openablePdfBytes(file.data.slice(0))
          const sizes = await getPageSizes(copy.slice(0))
          let fields: FormField[] = []
          try {
            fields = await extractFields(copy.slice(0))
          } catch (extractErr) {
            console.warn('AcroForm-Felder konnten nicht gelesen werden:', extractErr)
            extractErrors.push(
              extractErr instanceof Error ? extractErr.message : String(extractErr),
            )
          }
          try {
            const metaRaw = await window.acroform.readBesidePdf(
              file.path,
              settings.t2MetaSuffix || '_meta.json',
            )
            const metaDoc = metaRaw ? parseT2MetaJson(metaRaw) : null
            if (metaDoc) fields = applyT2MetaToFields(fields, metaDoc)
            let links = metaRaw ? legacyAcroformFromMetaRaw(metaRaw) : null
            const acroRaw = await window.acroform.readBesidePdf(file.path, '_acroform.json')
            const fromFile = acroRaw ? parseAcroformSidecarJson(acroRaw) : null
            if (fromFile) links = fromFile
            if (links) fields = applyAcroformSidecar(fields, links)
          } catch {
            /* sidecar optional */
          }
          fields = withIcdSync(fields)
          loaded.push({
            id: createDocId(),
            path: file.path,
            name: fileTitle(file.path),
            data: copy,
            pageSizes: sizes,
            fields,
            annotations: [],
            meta: { ...DEFAULT_DOC_META },
            dirty: false,
            lastSavedAt: null,
            viewRotation: 0,
            history: new HistoryStack(),
            clipboard: null,
          })
        }
        if (extractErrors.length) {
          setError(
            `AcroForm-Felder konnten nicht gelesen werden: ${extractErrors[0]}${
              extractErrors.length > 1 ? ` (+${extractErrors.length - 1})` : ''
            }`,
          )
        }
        setTabs((prev) => {
          const next = [...prev]
          let focusId: string | null = null
          for (const doc of loaded) {
            const idx = next.findIndex((t) => sameDocPath(t.path, doc.path))
            if (idx >= 0) {
              const existing = next[idx]!
              next[idx] = {
                ...existing,
                path: doc.path,
                name: doc.name,
                data: doc.data,
                pageSizes: doc.pageSizes,
                fields: doc.fields,
                annotations: [],
                meta: { ...DEFAULT_DOC_META },
                dirty: false,
                lastSavedAt: existing.lastSavedAt ?? null,
                viewRotation: 0,
                history: new HistoryStack(),
                clipboard: null,
              }
              focusId = existing.id
            } else {
              next.push(doc)
              focusId = doc.id
            }
          }
          if (focusId) {
            const id = focusId
            queueMicrotask(() => setActiveId(id))
          }
          return next
        })
        setSelectedIds([])
        setSelectedAnnotationId(null)
        setTool('fill')
        if (loaded.length) {
          const paths = loaded
            .map((d) => d.path)
            .filter((p): p is string => typeof p === 'string' && p.length > 0)
          if (paths.length) void window.acroform.recordRecentPdfs(paths)
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
      }
    },
    [settings.t2MetaSuffix, withIcdSync],
  )

  const openFiles = useCallback(async () => {
    const result = await window.acroform.openPdfDialog()
    if (!result?.length) return
    await openPdfEntries(result)
  }, [openPdfEntries])

  const openPaths = useCallback(
    async (paths: string[]) => {
      const entries: { path: string; data: ArrayBuffer }[] = []
      for (const filePath of paths) {
        try {
          const data = await window.acroform.readPdf(filePath)
          entries.push({ path: filePath, data })
        } catch (e) {
          console.warn('PDF konnte nicht geladen werden:', filePath, e)
        }
      }
      await openPdfEntries(entries)
    },
    [openPdfEntries],
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const startup = await window.acroform.getStartupFiles()
        if (!cancelled && startup?.length) await openPaths(startup)
      } finally {
        if (!cancelled) void window.acroform.rendererReady()
      }
    })()
    const off = window.acroform.onOpenPaths((paths) => {
      void openPaths(paths)
    })
    return () => {
      cancelled = true
      off()
    }
  }, [openPaths])

  const buildBytes = useCallback(async (doc: DocTab) => {
    const bytes = await writeDocument(doc.data.slice(0), doc.fields, doc.annotations, doc.meta)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  }, [])

  const requestSave = useCallback(
    (saveAs: boolean) => {
      if (!active) return
      setSavePrompt({ saveAs })
    },
    [active],
  )

  const save = useCallback(
    async (saveAs: boolean, mode: SaveExportMode = 'pdf'): Promise<boolean> => {
      if (!active) return false
      setBusy(true)
      setError(null)
      try {
        const fields = normalizeFieldsForPdf(active.fields)
        const written = await writeDocument(
          active.data.slice(0),
          fields,
          active.annotations,
          active.meta,
        )
        const buffer = written.buffer.slice(
          written.byteOffset,
          written.byteOffset + written.byteLength,
        ) as ArrayBuffer
        let path = active.path
        const suffix = settings.t2MetaSuffix || '_meta.json'
        const metaDoc = t2MetaDocument(fields)
        if (mode === 'meta-subdir' && metaDoc.mapping.length > 0) {
          // Ask for a target PDF path first (defines package name), then write
          // both PDF + meta into Name/Name.pdf + Name/Name_meta.json.
          if (saveAs || !path) {
            path = await window.acroform.savePdfDialog(active.name || 'formular.pdf', buffer)
            if (!path) return false
          }
          try {
            const packed = await window.acroform.writeMetaSubdir(
              path,
              buffer.slice(0),
              t2MetaJson(fields),
              suffix,
            )
            path = packed.pdfPath
            const acroJson = acroformSidecarJson(fields)
            if (acroJson) {
              try {
                await window.acroform.writeBesidePdf(path, acroJson, '_acroform.json')
              } catch (acroErr) {
                console.warn('AcroForm-Sidecar konnte nicht geschrieben werden:', acroErr)
              }
            }
          } catch (metaErr) {
            console.warn('Paket-Ordner konnte nicht geschrieben werden:', metaErr)
            setError(
              metaErr instanceof Error
                ? metaErr.message
                : 'PDF/Metadaten im Unterordner fehlgeschlagen',
            )
            return false
          }
        } else {
          if (saveAs || !path) {
            path = await window.acroform.savePdfDialog(active.name || 'formular.pdf', buffer)
          } else {
            path = await window.acroform.savePdf(path, buffer)
          }
          if (!path) return false
          if (mode === 'zip' && metaDoc.mapping.length > 0) {
            try {
              await window.acroform.writeT2Zip(path, buffer.slice(0), t2MetaJson(fields), suffix)
            } catch (metaErr) {
              console.warn('T2med-ZIP konnte nicht geschrieben werden:', metaErr)
              setError(
                metaErr instanceof Error
                  ? metaErr.message
                  : 'ZIP-Export fehlgeschlagen',
              )
            }
          }
          const acroJson = acroformSidecarJson(fields)
          if (acroJson && path) {
            try {
              await window.acroform.writeBesidePdf(path, acroJson, '_acroform.json')
            } catch (acroErr) {
              console.warn('AcroForm-Sidecar konnte nicht geschrieben werden:', acroErr)
            }
          }
        }
        const fresh = buffer.slice(0)
        const sizes = await getPageSizes(fresh.slice(0))
        // Safety net: written bytes must still expose AcroForm fields on reopen.
        if (fields.length > 0) {
          let verified = 0
          try {
            verified = (await extractFields(fresh.slice(0))).length
          } catch (verifyErr) {
            console.warn('Feld-Verify nach Speichern fehlgeschlagen:', verifyErr)
          }
          if (verified === 0) {
            setError(
              'PDF gespeichert, aber die Felder lassen sich daraus nicht wieder lesen. Bitte Datei prüfen.',
            )
          }
        }
        // Keep in-memory fields (same IDs) so selection/editing still works after save.
        // Re-extracting would mint new IDs and leave the UI unable to edit the selection.
        // Mutate tabsRef before setTabs — React may defer the setState updater, and the
        // quit/close save chain reads tabsRef immediately after await save().
        const nextTabs = tabsRef.current.map((t) =>
          t.id === active.id
            ? {
                ...t,
                path,
                name: fileTitle(path),
                data: fresh,
                pageSizes: sizes,
                fields,
                annotations: [],
                // Chrome (header/footer/watermark) is baked into bytes — clear to avoid stacking.
                meta: { ...DEFAULT_DOC_META },
                dirty: false,
                lastSavedAt: Date.now(),
              }
            : t,
        )
        tabsRef.current = nextTabs
        setTabs(nextTabs)
        setSelectedAnnotationId(null)
        if (path) void window.acroform.recordRecentPdfs([path])
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        return false
      } finally {
        setBusy(false)
      }
    },
    [active, settings.t2MetaSuffix],
  )

  const removeTabById = useCallback((id: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== id)
      setActiveId((cur) => {
        if (cur !== id) return cur
        return next[next.length - 1]?.id ?? null
      })
      return next
    })
    if (activeIdRef.current === id) {
      setSelectedIds([])
      setSelectedAnnotationId(null)
      setSearchHits([])
      setActiveSearchIndex(-1)
    }
  }, [])

  const beginSaveDirtyChain = useCallback(() => {
    const dirty = tabsRef.current.filter((t) => t.dirty)
    if (!dirty.length) {
      void window.acroform.finishClose({ quit: pendingQuitRef.current })
      return
    }
    const target = dirty[0]!
    flushSync(() => setActiveId(target.id))
    setSavePrompt({
      saveAs: !target.path,
      afterSave: 'quit',
    })
  }, [])

  const tryCloseTab = useCallback(
    async (id: string) => {
      const doc = tabsRef.current.find((t) => t.id === id)
      if (!doc) return
      if (!doc.dirty) {
        removeTabById(id)
        return
      }
      if (id !== activeIdRef.current) {
        flushSync(() => setActiveId(id))
      }
      const choice = await window.acroform.showUnsavedDialog()
      if (choice === 'cancel') return
      if (choice === 'discard') {
        removeTabById(id)
        return
      }
      setSavePrompt({
        saveAs: !doc.path,
        afterSave: 'close-tab',
        closeTabId: id,
      })
    },
    [removeTabById],
  )

  useEffect(() => {
    return window.acroform.onBeforeClose(({ quit }) => {
      if (beforeCloseBusyRef.current) return
      beforeCloseBusyRef.current = true
      void (async () => {
        try {
          const dirty = tabsRef.current.some((t) => t.dirty)
          if (!dirty) {
            await window.acroform.finishClose({ quit })
            return
          }
          const choice = await window.acroform.showUnsavedDialog()
          if (choice === 'cancel') {
            await window.acroform.closePromptFinished()
            return
          }
          if (choice === 'discard') {
            await window.acroform.finishClose({ quit })
            return
          }
          pendingQuitRef.current = quit
          beginSaveDirtyChain()
        } finally {
          beforeCloseBusyRef.current = false
        }
      })()
    })
  }, [beginSaveDirtyChain])

  const replaceActiveBytes = useCallback(
    async (bytes: Uint8Array, markDirty = true) => {
      if (!active) return
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer
      const sizes = await getPageSizes(buffer)
      let fields: FormField[] = []
      try {
        fields = await extractFields(buffer)
      } catch {
        fields = active.fields
      }
      patchActive(
        (t) => ({
          ...t,
          data: buffer,
          pageSizes: sizes,
          fields,
          annotations: [],
          dirty: markDirty,
        }),
        true,
      )
    },
    [active, patchActive],
  )

  // Thumbnails when active doc changes
  useEffect(() => {
    if (!active) {
      setThumbnails([])
      setBookmarks([])
      return
    }
    let cancelled = false
    void (async () => {
      // Let the main canvas paint the first page before thumbnail work starts.
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 60)
      })
      if (cancelled) return
      const pdf = await pdfjs.getDocument({
        data: new Uint8Array(active.data.slice(0)),
        useSystemFonts: true,
        isEvalSupported: false,
      } as Parameters<typeof pdfjs.getDocument>[0]).promise
      const thumbs: (string | null)[] = []
      const outlines = await extractBookmarks(pdf)
      if (!cancelled) setBookmarks(outlines)
      const dpr = canvasOutputScale()
      const targetCssWidth = 184
      for (let i = 1; i <= pdf.numPages; i++) {
        if (cancelled) return
        const page = await pdf.getPage(i)
        const base = page.getViewport({ scale: 1 })
        const scale = Math.max(0.45, (targetCssWidth * dpr) / Math.max(1, base.width))
        const viewport = page.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          thumbs.push(null)
          continue
        }
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        await page.render({ canvasContext: ctx, viewport }).promise
        thumbs.push(canvas.toDataURL('image/jpeg', 0.88))
        if (!cancelled && (i === 1 || i % 3 === 0)) setThumbnails([...thumbs])
      }
      if (!cancelled) setThumbnails(thumbs)
    })()
    return () => {
      cancelled = true
    }
  }, [active?.id, active?.data])

  useEffect(() => {
    if (!active) {
      setCanUndo(false)
      setCanRedo(false)
      return
    }
    setCanUndo(active.history.canUndo)
    setCanRedo(active.history.canRedo)
  }, [active])

  const changeFields = useCallback(
    (fields: FormField[], options?: { history?: boolean }) => {
      patchActive(
        (t) => ({ ...t, fields: withIcdSync(fields), dirty: true }),
        options?.history !== false,
      )
    },
    [patchActive, withIcdSync],
  )
  const changeAnnotations = useCallback(
    (annotations: Annotation[], options?: { history?: boolean }) => {
      patchActive((t) => ({ ...t, annotations, dirty: true }), options?.history !== false)
    },
    [patchActive],
  )

  const handleMenu = useCallback(
    async (action: MenuAction) => {
      if (
        action === 'copy' ||
        action === 'paste' ||
        action === 'duplicate' ||
        action === 'analyze-form'
      ) {
        const now = Date.now()
        if (now - lastEditShortcutAt.current < 40) return
        lastEditShortcutAt.current = now
      }
      switch (action) {
        case 'open':
          void openFiles()
          break
        case 'save':
          requestSave(false)
          break
        case 'save-as':
          requestSave(true)
          break
        case 'close-tab':
          if (!activeId) break
          await tryCloseTab(activeId)
          break
        case 'print':
          if (!active) break
          setBusy(true)
          try {
            await window.acroform.printPdf(await buildBytes(active))
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
          } finally {
            setBusy(false)
          }
          break
        case 'email':
          if (!active) break
          await window.acroform.emailPdf(active.path, await buildBytes(active))
          break
        case 'export-t2-meta': {
          if (!active) break
          const fields = normalizeFieldsForPdf(active.fields)
          const suffix = settings.t2MetaSuffix || '_meta.json'
          await window.acroform.exportT2MetaDialog(
            t2MetaSuggestedName(active.name, suffix),
            t2MetaJson(fields),
            suffix,
          )
          break
        }
        case 'export-fields-json':
          if (!active) break
          await window.acroform.exportTextDialog(
            `${active.name.replace(/\.pdf$/i, '')}-felder.json`,
            JSON.stringify(active.fields, null, 2),
            'json',
          )
          break
        case 'export-fields-csv':
          if (!active) break
          await window.acroform.exportTextDialog(
            `${active.name.replace(/\.pdf$/i, '')}-felder.csv`,
            fieldsToCsv(active.fields),
            'csv',
          )
          break
        case 'export-fdf':
          if (!active) break
          await window.acroform.exportTextDialog(
            `${active.name.replace(/\.pdf$/i, '')}.fdf`,
            fieldsToFdf(active.fields, active.name),
            'fdf',
          )
          break
        case 'export-xfdf':
          if (!active) break
          await window.acroform.exportTextDialog(
            `${active.name.replace(/\.pdf$/i, '')}.xfdf`,
            fieldsToXfdf(active.fields, active.name),
            'xfdf',
          )
          break
        case 'import-fdf':
        case 'import-xfdf': {
          if (!active) break
          const raw = await window.acroform.importTextDialog(
            action === 'import-fdf' ? 'fdf' : 'xfdf',
          )
          if (!raw) break
          const values = parseFieldValues(raw)
          patchActive((t) => ({
            ...t,
            fields: withIcdSync(applyValuesToFields(t.fields, values)),
            dirty: true,
          }))
          break
        }
        case 'export-favorites':
          await window.acroform.exportFavoritesDialog(favorites)
          break
        case 'import-favorites': {
          const imported = await window.acroform.importFavoritesDialog()
          if (!imported) break
          const merged = [...imported, ...favorites]
          const seen = new Set<string>()
          const unique: FavoriteField[] = []
          for (const f of merged) {
            const key = `${f.type}:${f.name}`
            if (seen.has(key)) continue
            seen.add(key)
            unique.push(f)
          }
          setFavorites(unique)
          await window.acroform.saveFavorites(unique)
          break
        }
        case 'export-png':
        case 'export-jpeg': {
          if (!active) break
          const page = await pdfjs
            .getDocument({ data: active.data.slice(0) })
            .promise.then((p) => p.getPage(currentPage + 1))
          const viewport = page.getViewport({ scale: 2 })
          const canvas = document.createElement('canvas')
          canvas.width = viewport.width
          canvas.height = viewport.height
          const ctx = canvas.getContext('2d')
          if (!ctx) break
          await page.render({ canvasContext: ctx, viewport }).promise
          const jpeg = action === 'export-jpeg'
          const dataUrl = canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.92)
          await window.acroform.exportImageDialog(
            `${active.name.replace(/\.pdf$/i, '')}-s${currentPage + 1}.${jpeg ? 'jpg' : 'png'}`,
            dataUrl,
          )
          break
        }
        case 'export-pdfa': {
          if (!active) break
          const built = await buildBytes(active)
          const out = await exportPdfALight(built)
          const buffer = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
          await window.acroform.savePdfDialog(
            `${active.name.replace(/\.pdf$/i, '')}-pdfa-light.pdf`,
            buffer,
          )
          break
        }
        case 'flatten': {
          if (!active) break
          const built = await buildBytes(active)
          const out = await flattenForm(built)
          await replaceActiveBytes(out)
          break
        }
        case 'merge': {
          const files = await window.acroform.openPdfDialog()
          if (!files?.length) break
          const extra = []
          for (const file of files) extra.push(await openablePdfBytes(file.data.slice(0)))
          const parts = active ? [await buildBytes(active), ...extra] : extra
          const merged = await mergePdfs(parts)
          const buffer = merged.buffer.slice(
            merged.byteOffset,
            merged.byteOffset + merged.byteLength,
          ) as ArrayBuffer
          const sizes = await getPageSizes(buffer)
          const fields = await extractFields(buffer)
          const tab: DocTab = {
            id: createDocId(),
            path: null,
            name: 'zusammengefuegt.pdf',
            data: buffer,
            pageSizes: sizes,
            fields,
            annotations: [],
            meta: { ...DEFAULT_DOC_META },
            dirty: true,
            lastSavedAt: null,
            viewRotation: 0,
            history: new HistoryStack(),
            clipboard: null,
          }
          setTabs((prev) => [...prev, tab])
          setActiveId(tab.id)
          break
        }
        case 'extract-pages': {
          if (!active) break
          const raw = window.prompt(
            'Seiten extrahieren (z.B. 1-3,5):',
            String(currentPage + 1),
          )
          if (!raw) break
          const indexes: number[] = []
          for (const part of raw.split(',')) {
            if (part.includes('-')) {
              const [a, b] = part.split('-').map((n) => Number(n.trim()))
              for (let i = a; i <= b; i++) indexes.push(i - 1)
            } else {
              indexes.push(Number(part.trim()) - 1)
            }
          }
          const valid = indexes.filter((i) => i >= 0 && i < active.pageSizes.length)
          if (!valid.length) break
          const out = await extractPages(active.data, valid)
          const buffer = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
          const sizes = await getPageSizes(buffer)
          const fields = await extractFields(buffer)
          const tab: DocTab = {
            id: createDocId(),
            path: null,
            name: `${active.name.replace(/\.pdf$/i, '')}-auszug.pdf`,
            data: buffer,
            pageSizes: sizes,
            fields,
            annotations: [],
            meta: { ...DEFAULT_DOC_META },
            dirty: true,
            lastSavedAt: null,
            viewRotation: 0,
            history: new HistoryStack(),
            clipboard: null,
          }
          setTabs((prev) => [...prev, tab])
          setActiveId(tab.id)
          break
        }
        case 'undo': {
          if (!active) break
          const snap = active.history.undo({
            fields: active.fields,
            annotations: active.annotations,
            meta: active.meta,
            pageOrder: null,
          })
          if (!snap) break
          setTabs((prev) =>
            prev.map((t) =>
              t.id === active.id
                ? {
                    ...t,
                    fields: snap.fields,
                    annotations: snap.annotations,
                    meta: snap.meta,
                    dirty: true,
                  }
                : t,
            ),
          )
          break
        }
        case 'redo': {
          if (!active) break
          const snap = active.history.redo({
            fields: active.fields,
            annotations: active.annotations,
            meta: active.meta,
            pageOrder: null,
          })
          if (!snap) break
          setTabs((prev) =>
            prev.map((t) =>
              t.id === active.id
                ? {
                    ...t,
                    fields: snap.fields,
                    annotations: snap.annotations,
                    meta: snap.meta,
                    dirty: true,
                  }
                : t,
            ),
          )
          break
        }
        case 'copy':
          if (!active || !selectedIds.length) break
          patchActive(
            (t) => ({
              ...t,
              clipboard: t.fields.filter((f) => selectedIds.includes(f.id)),
            }),
            false,
          )
          break
        case 'paste': {
          if (!active?.clipboard?.length) break
          const pastedIds: string[] = []
          patchActive((t) => {
            const names = t.fields.map((f) => f.name)
            const used = [...names]
            const pasted = t.clipboard!.map((f) => {
              const id = createFieldId()
              pastedIds.push(id)
              const name = defaultPasteName(f.name, used)
              used.push(name)
              return cloneFieldForPaste(f, id, name, 12, -12)
            })
            return { ...t, fields: [...t.fields, ...pasted], dirty: true }
          })
          setSelectedIds(pastedIds)
          setSelectedAnnotationId(null)
          break
        }
        case 'duplicate': {
          if (!active || !selectedIds.length) break
          const pastedIds: string[] = []
          patchActive((t) => {
            const selected = t.fields.filter((f) => selectedIds.includes(f.id))
            const used = t.fields.map((f) => f.name)
            const pasted = selected.map((f) => {
              const id = createFieldId()
              pastedIds.push(id)
              const name = defaultPasteName(f.name, used)
              used.push(name)
              return cloneFieldForPaste(f, id, name, 12, -12)
            })
            return {
              ...t,
              clipboard: selected,
              fields: [...t.fields, ...pasted],
              dirty: true,
            }
          })
          setSelectedIds(pastedIds)
          setSelectedAnnotationId(null)
          break
        }
        case 'analyze-form':
          if (!active) break
          setTool('select')
          setAnalyzeRequestId((n) => n + 1)
          break
        case 'select-all':
          if (!active) break
          setSelectedIds(active.fields.map((f) => f.id))
          break
        case 'delete-selected':
          if (!active) break
          patchActive((t) => ({
            ...t,
            fields: t.fields.filter((f) => !selectedIds.includes(f.id)),
            annotations: t.annotations.filter((a) => a.id !== selectedAnnotationId),
            dirty: true,
          }))
          setSelectedIds([])
          setSelectedAnnotationId(null)
          break
        case 'settings':
        case 'check-updates':
          setSettingsOpen(true)
          break
        case 'shortcuts':
          setShortcutsOpen(true)
          break
        case 'reveal':
          if (active?.path) void window.acroform.revealInFolder(active.path)
          break
        case 'zoom-in':
          setZoom((z) => Math.min(4, Math.round((z + 0.1) * 10) / 10))
          break
        case 'zoom-out':
          setZoom((z) => Math.max(0.4, Math.round((z - 0.1) * 10) / 10))
          break
        case 'zoom-reset':
          setZoom(1.15)
          break
        case 'fit-width':
          if (active?.pageSizes[0]) {
            const pane = document.querySelector('.canvas-pane') as HTMLElement | null
            const w = pane?.clientWidth || 800
            setZoom(Math.max(0.4, (w - 64) / active.pageSizes[0].width))
          }
          break
        case 'fit-page':
          if (active?.pageSizes[0]) {
            const pane = document.querySelector('.canvas-pane') as HTMLElement | null
            const w = pane?.clientWidth || 800
            const h = pane?.clientHeight || 600
            const zx = (w - 64) / active.pageSizes[0].width
            const zy = (h - 64) / active.pageSizes[0].height
            setZoom(Math.max(0.4, Math.min(zx, zy)))
          }
          break
        case 'rotate-view-cw':
          patchActive(
            (t) => ({
              ...t,
              viewRotation: ((t.viewRotation + 90) % 360) as 0 | 90 | 180 | 270,
            }),
            false,
          )
          break
        case 'rotate-view-ccw':
          patchActive(
            (t) => ({
              ...t,
              viewRotation: ((t.viewRotation + 270) % 360) as 0 | 90 | 180 | 270,
            }),
            false,
          )
          break
        case 'rotate-page-cw':
          if (!active) break
          {
            const baked = await buildBytes(active)
            await replaceActiveBytes(await rotatePages(baked, [currentPage], 90))
          }
          break
        case 'delete-page':
          if (!active || active.pageSizes.length <= 1) break
          {
            const baked = await buildBytes(active)
            await replaceActiveBytes(await deletePages(baked, [currentPage]))
          }
          break
        case 'insert-blank-page':
          if (!active) break
          {
            const baked = await buildBytes(active)
            await replaceActiveBytes(
              await insertBlankPage(baked, currentPage + 1, active.pageSizes[currentPage]),
            )
          }
          break
        case 'toggle-dark':
          void window.acroform.saveSettings({ darkMode: !settings.darkMode }).then(setSettings)
          break
        case 'toggle-snap':
          void window.acroform
            .saveSettings({ snapToGrid: !settings.snapToGrid })
            .then(setSettings)
          break
        case 'toggle-nav':
          setNavOpen((v) => !v)
          break
        case 'find':
          setNavOpen(true)
          findFocusRef.current = true
          break
        case 'open-fill-demo': {
          setBusy(true)
          setError(null)
          try {
            const demo = await createFillDemo()
            const sizes = await getPageSizes(demo.data)
            const id = createDocId()
            setTabs((prev) => [
              ...prev,
              {
                id,
                path: null,
                name: demo.name,
                data: demo.data,
                pageSizes: sizes,
                fields: evaluateCalculations(demo.fields),
                annotations: [],
                meta: { ...DEFAULT_DOC_META },
                dirty: true,
                lastSavedAt: null,
                viewRotation: 0,
                history: new HistoryStack(),
                clipboard: null,
              },
            ])
            setActiveId(id)
            setSelectedIds([])
            setSelectedAnnotationId(null)
            setTool('fill')
            setNavOpen(true)
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
          } finally {
            setBusy(false)
          }
          break
        }
        default:
          break
      }
    },
    [
      active,
      activeId,
      buildBytes,
      currentPage,
      favorites,
      openFiles,
      patchActive,
      replaceActiveBytes,
      requestSave,
      selectedAnnotationId,
      selectedIds,
      settings.darkMode,
      settings.snapToGrid,
      settings.t2MetaSuffix,
      tabs,
      tryCloseTab,
      withIcdSync,
    ],
  )

  const onFormButton = useCallback(
    (field: FormField) => {
      const action = field.buttonAction ?? 'none'
      if (action === 'none') return
      if (action === 'print') {
        void handleMenu('print')
        return
      }
      if (action === 'save') {
        requestSave(false)
        return
      }
      if (action === 'reset') {
        patchActive((t) => ({ ...t, fields: resetFormValues(t.fields), dirty: true }))
        return
      }
      patchActive((t) => ({ ...t, fields: evaluateCalculations(t.fields), dirty: true }))
    },
    [handleMenu, patchActive, requestSave],
  )

  useEffect(() => window.acroform.onMenuAction((a) => void handleMenu(a)), [handleMenu])

  useEffect(() => {
    const isTypingTarget = (target: HTMLElement | null) => {
      if (!target) return false
      const tag = target.tagName
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target.isContentEditable
      )
    }

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = isTypingTarget(target)
      const mod = e.ctrlKey || e.metaKey

      // Field clipboard: Chromium often eats Ctrl+C/V before the Electron menu.
      if (mod && !e.altKey && !typing) {
        const key = e.key.toLowerCase()
        if (key === 'c' || key === 'v' || key === 'd' || (key === 'a' && e.shiftKey)) {
          e.preventDefault()
          if (key === 'c') void handleMenu('copy')
          else if (key === 'v') void handleMenu('paste')
          else if (key === 'd') void handleMenu('duplicate')
          else void handleMenu('analyze-form')
          return
        }
      }

      if (e.key === 'Escape' && !typing) {
        if (tool !== 'select' && tool !== 'fill') {
          e.preventDefault()
          setTool('select')
        }
        return
      }

      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      if (!selectedIds.length && !selectedAnnotationId) return
      if (typing && target) {
        // Allow Del while Favoriten-Suche focused; block only in property editors / canvas inputs.
        const inFieldEditor =
          !!target.closest('.form-grid') ||
          !!target.closest('.field-input') ||
          !!target.closest('.ann-editor') ||
          !!target.closest('.options-table')
        if (inFieldEditor) return
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
          const input = target as HTMLInputElement | HTMLTextAreaElement
          if ((input.value ?? '').length > 0) return
        }
      }
      e.preventDefault()
      void handleMenu('delete-selected')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [handleMenu, selectedAnnotationId, selectedIds.length, tool])

  const acceptFieldSuggestions = useCallback(() => {
    if (!fieldSuggestions.length) return
    const ids: string[] = []
    patchActive((t) => {
      const used = t.fields.map((f) => f.name)
      const created = fieldSuggestions.map((s, i) => {
        const id = createFieldId()
        ids.push(id)
        const type = isCheckboxMark(s.rect) ? ('checkbox' as const) : ('text' as const)
        const name = defaultFieldName(type, used)
        used.push(name)
        return {
          ...DEFAULT_FIELD,
          id,
          name,
          type,
          exportValue: type === 'checkbox' ? 'Yes' : '',
          pageIndex: s.pageIndex,
          rect: s.rect,
          tabOrder: t.fields.length + i + 1,
        }
      })
      return { ...t, fields: [...t.fields, ...created], dirty: true }
    })
    setFieldSuggestions([])
    setSelectedIds(ids)
    setSelectedAnnotationId(null)
    setTool('select')
  }, [fieldSuggestions, patchActive])

  useEffect(() => {
    void window.acroform.saveSettings({ lastZoom: zoom })
  }, [zoom])

  function goToSearchHit(index: number) {
    const hits = searchHitsRef.current
    if (!hits.length) return
    const i = ((index % hits.length) + hits.length) % hits.length
    const hit = hits[i]!
    setActiveSearchIndex(i)
    setCurrentPage(hit.pageIndex)
    setScrollToPage(hit.pageIndex)
    setTimeout(() => setScrollToPage(null), 400)
  }

  async function runSearch() {
    if (!active) return
    const q = searchQueryRef.current
    const hits = await searchPdf(active.data, q)
    setSearchHits(hits)
    searchHitsRef.current = hits
    setLastSearchedQuery(q.trim())
    lastSearchedQueryRef.current = q.trim()
    if (hits.length) goToSearchHit(0)
    else setActiveSearchIndex(-1)
  }

  function searchNext() {
    const q = searchQueryRef.current.trim()
    if (
      !searchHitsRef.current.length ||
      q !== lastSearchedQueryRef.current
    ) {
      void runSearch()
      return
    }
    goToSearchHit(
      activeSearchIndexRef.current < 0 ? 0 : activeSearchIndexRef.current + 1,
    )
  }

  function searchPrev() {
    const q = searchQueryRef.current.trim()
    if (
      !searchHitsRef.current.length ||
      q !== lastSearchedQueryRef.current
    ) {
      void runSearch()
      return
    }
    goToSearchHit(
      activeSearchIndexRef.current < 0 ? 0 : activeSearchIndexRef.current - 1,
    )
  }

  function placeFavorite(fav: FavoriteField) {
    setTool('select')
    setPendingFavorite({
      ...DEFAULT_FIELD,
      ...fav,
      id: fav.id,
      pageIndex: 0,
      rect: { x: 0, y: 0, width: 0, height: 0 },
      value: '',
      checked: false,
      required: fav.required ?? false,
      readOnly: false,
      tooltip: fav.tooltip ?? '',
      format: fav.format ?? 'none',
      fontBold: fav.fontBold ?? false,
      fontItalic: fav.fontItalic ?? false,
      fontUnderline: fav.fontUnderline ?? false,
      richValue: '',
      tabOrder: 0,
      buttonLabel: 'OK',
      calculateFrom: [],
      calculateOp: null,
      calculateScript: null,
    })
    setSidebarTab('fields')
  }

  return (
    <div className="app">
      <Toolbar
        fileName={active?.name ?? null}
        dirty={!!active?.dirty}
        lastSavedAt={active?.lastSavedAt ?? null}
        tool={tool}
        zoom={zoom}
        canSave={!!active}
        canUndo={canUndo}
        canRedo={canRedo}
        onOpen={() => void openFiles()}
        onSave={() => requestSave(false)}
        onPrint={() => void handleMenu('print')}
        onUndo={() => void handleMenu('undo')}
        onRedo={() => void handleMenu('redo')}
        onTool={setTool}
        onZoom={setZoom}
        onSettings={() => setSettingsOpen(true)}
        onToggleNav={() => setNavOpen((v) => !v)}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        sidebarOpen={sidebarOpen}
        onAnalyze={() => void handleMenu('analyze-form')}
      />

      <DocTabs
        tabs={tabs.map((t) => ({ id: t.id, title: t.name, dirty: t.dirty }))}
        activeId={activeId}
        onSelect={(id) => {
          setActiveId(id)
          setSelectedIds([])
          setSelectedAnnotationId(null)
          setSearchHits([])
          setActiveSearchIndex(-1)
          setCurrentPage(0)
          setFieldSuggestions([])
        }}
        onClose={(id) => {
          void tryCloseTab(id)
        }}
        onNew={() => void openFiles()}
      />

      <div
        className="workspace"
        style={{
          ['--nav-col' as string]: `${navOpen ? navWidth : PANEL_RAIL}px`,
          ['--sidebar-col' as string]: `${sidebarOpen ? sidebarWidth : PANEL_RAIL}px`,
        }}
      >
        <div className="panel-slot">
          <NavPanel
            open={navOpen}
            onToggle={() => setNavOpen((v) => !v)}
            pageCount={active?.pageSizes.length ?? 0}
            currentPage={currentPage}
            thumbnails={thumbnails}
            bookmarks={bookmarks}
            searchQuery={searchQuery}
            searchHits={searchHits}
            activeSearchIndex={activeSearchIndex}
            onSearchQuery={(q) => {
              setSearchQuery(q)
              if (!q.trim()) {
                setSearchHits([])
                setActiveSearchIndex(-1)
                setLastSearchedQuery('')
              }
            }}
            onSearch={() => void runSearch()}
            onSearchNext={searchNext}
            onSearchPrev={searchPrev}
            onGotoHit={goToSearchHit}
            onGotoPage={(i) => {
              setCurrentPage(i)
              setScrollToPage(i)
              setTimeout(() => setScrollToPage(null), 400)
            }}
            viewportSlices={viewportSlices}
          />
          {navOpen && (
            <PanelSplitter
              side="left"
              width={navWidth}
              min={NAV_WIDTH_MIN}
              max={NAV_WIDTH_MAX}
              onWidth={setNavWidth}
            />
          )}
        </div>

        <main className="canvas-pane">
          {!active && (
            <div className="empty-state">
              <div className="brand-mark" style={{ width: 48, height: 48, fontSize: 18 }}>
                AF
              </div>
              <h1>AcroForm PDF</h1>
              <p>
                Formulare, Markierungen, Seitenbearbeitung, Export und T2med-Tags — ohne Cloud und
                ohne KI.
              </p>
              <button type="button" className="btn primary" onClick={() => void openFiles()}>
                PDF öffnen
              </button>
              {busy && <p className="muted">Lade…</p>}
              {error && <p className="status-pill warn">{error}</p>}
            </div>
          )}

          {active && (
            <>
              {error && (
                <div style={{ marginBottom: 12 }}>
                  <span className="status-pill warn">{error}</span>
                </div>
              )}
              {fieldSuggestions.length > 0 && (
                <div className="suggest-bar">
                  <span>
                    {fieldSuggestions.length} leere Zellen erkannt — grüne Rahmen prüfen, dann
                    übernehmen.
                  </span>
                  <button type="button" className="btn primary" onClick={acceptFieldSuggestions}>
                    Alle übernehmen
                  </button>
                  <button type="button" className="btn" onClick={() => setFieldSuggestions([])}>
                    Verwerfen
                  </button>
                </div>
              )}
              <PdfCanvas
                data={active.data}
                pageSizes={active.pageSizes}
                fields={active.fields}
                annotations={active.annotations}
                selectedIds={selectedIds}
                selectedAnnotationId={selectedAnnotationId}
                tool={tool}
                zoom={zoom}
                viewRotation={active.viewRotation}
                snapToGrid={settings.snapToGrid}
                gridSize={settings.gridSize}
                authorName={settings.authorName}
                showFieldHints={settings.showFieldHints !== false}
                scrollToPage={scrollToPage}
                searchHits={searchHits}
                activeSearchIndex={activeSearchIndex}
                onSelectSearchHit={goToSearchHit}
                onSelect={selectFields}
                onSelectAnnotation={selectAnnotation}
                onChangeFields={changeFields}
                onChangeAnnotations={changeAnnotations}
                onPlaceFavorite={pendingFavorite}
                consumePlaceFavorite={() => setPendingFavorite(null)}
                onPageVisible={setCurrentPage}
                onViewportChange={setViewportSlices}
                onDeleteSelected={() => void handleMenu('delete-selected')}
                onCopySelected={() => void handleMenu('copy')}
                onPasteSelected={() => void handleMenu('paste')}
                onDuplicateSelected={() => void handleMenu('duplicate')}
                onShowFieldProps={() => {
                  setSidebarOpen(true)
                  setSidebarTab('fields')
                }}
                onShowAnnProps={() => {
                  setSidebarOpen(true)
                  setSidebarTab('marks')
                }}
                onPlaced={() => setTool('select')}
                analyzeRequestId={analyzeRequestId}
                analyzePageIndex={currentPage}
                fieldSuggestions={fieldSuggestions}
                onFieldSuggestions={setFieldSuggestions}
                onToggleSuggestion={(index) =>
                  setFieldSuggestions((prev) => prev.filter((_, i) => i !== index))
                }
                onButtonAction={onFormButton}
              />
            </>
          )}
        </main>

        <div className="panel-slot">
        {sidebarOpen && (
          <PanelSplitter
            side="right"
            width={sidebarWidth}
            min={SIDEBAR_WIDTH_MIN}
            max={SIDEBAR_WIDTH_MAX}
            onWidth={setSidebarWidth}
          />
        )}
        {!sidebarOpen ? (
          <aside className="sidebar-rail" aria-label="Eigenschaften eingeklappt">
            <button
              type="button"
              className="panel-rail-btn"
              onClick={() => setSidebarOpen(true)}
              title="Eigenschaften ausklappen"
            >
              Eigenschaften
            </button>
          </aside>
        ) : (
        <Sidebar
          tab={sidebarTab}
          onTab={setSidebarTab}
          fields={active?.fields ?? []}
          annotations={active?.annotations ?? []}
          meta={active?.meta ?? DEFAULT_DOC_META}
          selectedIds={selectedIds}
          selectedAnnotationId={selectedAnnotationId}
          onSelect={selectFields}
          onSelectAnnotation={selectAnnotation}
          onUpdateField={(id, patch) =>
            patchActive((t) => ({
              ...t,
              fields: withIcdSync(
                t.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
              ),
              dirty: true,
            }))
          }
          onSyncIcdKlartexte={() =>
            patchActive((t) => ({
              ...t,
              fields: withIcdSync(t.fields),
              dirty: true,
            }))
          }
          onUpdateAnnotation={(id, patch) =>
            patchActive((t) => ({
              ...t,
              annotations: t.annotations.map((a) => (a.id === id ? { ...a, ...patch } : a)),
              dirty: true,
            }))
          }
          onUpdateMeta={(patch) =>
            patchActive((t) => ({ ...t, meta: { ...t.meta, ...patch }, dirty: true }))
          }
          onDeleteSelected={() => void handleMenu('delete-selected')}
          onRecalc={() =>
            patchActive((t) => ({
              ...t,
              fields: evaluateCalculations(t.fields),
              dirty: true,
            }))
          }
          favorites={favorites}
          onFavoritesChange={(f) => {
            setFavorites(f)
            void window.acroform.saveFavorites(f)
          }}
          onPlaceFavorite={placeFavorite}
          onExportFavorites={() => void handleMenu('export-favorites')}
          onImportFavorites={() => void handleMenu('import-favorites')}
        />
        )}
        </div>
      </div>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={async (partial) => setSettings(await window.acroform.saveSettings(partial))}
        onIcdCatalogChange={refreshIcdCatalog}
      />
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <SaveOptionsModal
        open={!!savePrompt}
        hasPlaceholders={t2MetaDocument(active?.fields ?? []).mapping.length > 0}
        onCancel={() => {
          const after = savePrompt?.afterSave
          setSavePrompt(null)
          if (after === 'quit') void window.acroform.closePromptFinished()
        }}
        onConfirm={(mode) => {
          const as = savePrompt?.saveAs ?? false
          const after = savePrompt?.afterSave
          const tabId = savePrompt?.closeTabId
          setSavePrompt(null)
          void (async () => {
            const ok = await save(as, mode)
            if (!ok) return
            if (after === 'close-tab' && tabId) {
              const doc = tabsRef.current.find((t) => t.id === tabId)
              if (doc && !doc.dirty) removeTabById(tabId)
              return
            }
            if (after === 'quit') {
              const dirty = tabsRef.current.filter((t) => t.dirty)
              if (!dirty.length) {
                await window.acroform.finishClose({ quit: pendingQuitRef.current })
                return
              }
              beginSaveDirtyChain()
            }
          })()
        }}
      />
    </div>
  )
}

function defaultPasteName(base: string, existing: string[]): string {
  const set = new Set(existing)
  if (!set.has(base)) return base
  let n = 2
  while (set.has(`${base}_${n}`)) n += 1
  return `${base}_${n}`
}

/** New field id/name/offset; keeps size, type and text formatting. */
function cloneFieldForPaste(
  f: FormField,
  id: string,
  name: string,
  dx: number,
  dy: number,
): FormField {
  return {
    ...f,
    id,
    name,
    rect: {
      ...f.rect,
      x: f.rect.x + dx,
      y: f.rect.y + dy,
    },
    // Fresh instance — keep formatting, drop filled test content.
    value: '',
    richValue: '',
    checked: false,
  }
}
