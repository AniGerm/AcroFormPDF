import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import * as pdfjs from 'pdfjs-dist'
import { canvasOutputScale } from '../lib/pdfjsClient'
import { pdfRectToScreen, screenRectToPdf } from '../lib/coords'
import { snapFieldPlacement, type SnapGuide } from '../lib/fieldSnap'
import {
  extractLineGrid,
  fitRectToCell,
  suggestEmptyCells,
  type PageLineGrid,
} from '../lib/pageGeometry'
import { normalizeFieldsForPdf } from '../lib/t2Mapping'
import type {
  Annotation,
  AnnotationType,
  FormField,
  PageSize,
  PdfPoint,
  PdfRect,
  SearchHit,
  ToolMode,
} from '../../shared/types'
import {
  createAnnotationId,
  createFieldId,
  DEFAULT_FIELD,
  defaultFieldName,
  snapRect,
} from '../../shared/types'
import {
  NOTE_FLAG_COLOR,
  arrowHeadPoints,
  arrowLineInBox,
  defaultFillOpacity,
  noteStyleOf,
  stampDisplayLabel,
  withAnnotationDefaults,
} from '../lib/annotationUtils'
import { cssFontFamily, cssFontWeight, normalizeTextStyle } from '../lib/textStyle'

type Handle = 'nw' | 'ne' | 'sw' | 'se'

interface Props {
  data: ArrayBuffer
  pageSizes: PageSize[]
  fields: FormField[]
  annotations: Annotation[]
  selectedIds: string[]
  selectedAnnotationId: string | null
  tool: ToolMode
  zoom: number
  viewRotation: 0 | 90 | 180 | 270
  snapToGrid: boolean
  gridSize: number
  authorName: string
  /** Light field-name hints in empty widgets (not written into the PDF). */
  showFieldHints?: boolean
  scrollToPage: number | null
  searchHits?: SearchHit[]
  activeSearchIndex?: number
  onSelectSearchHit?: (index: number) => void
  onSelect: (ids: string[]) => void
  onSelectAnnotation: (id: string | null) => void
  onChangeFields: (fields: FormField[], options?: { history?: boolean }) => void
  onChangeAnnotations: (annotations: Annotation[], options?: { history?: boolean }) => void
  /** After placing a field/annotation, return to mouse/select so the tool does not stick. */
  onPlaced?: () => void
  onPlaceFavorite?: FormField | null
  consumePlaceFavorite?: () => void
  onPageVisible?: (pageIndex: number) => void
  onViewportChange?: (
    slices: { pageIndex: number; topRatio: number; bottomRatio: number }[],
  ) => void
  onDeleteSelected?: () => void
  onCopySelected?: () => void
  onPasteSelected?: () => void
  onDuplicateSelected?: () => void
  onShowFieldProps?: () => void
  onShowAnnProps?: () => void
  /** Bump to run form-cell analysis on the focused page. */
  analyzeRequestId?: number
  analyzePageIndex?: number
  fieldSuggestions?: { pageIndex: number; rect: PdfRect }[]
  onFieldSuggestions?: (suggestions: { pageIndex: number; rect: PdfRect }[]) => void
  onToggleSuggestion?: (index: number) => void
  /** Fill-mode click on a push button (print, save, reset, calculate). */
  onButtonAction?: (field: FormField) => void
}

interface CtxMenu {
  x: number
  y: number
  kind: 'field' | 'ann'
  fieldId?: string
  annId?: string
}

interface DragState {
  kind: 'move' | 'resize' | 'draw' | 'move-ann' | 'resize-ann' | 'ink'
  ids: string[]
  annId?: string
  handle?: Handle
  startX: number
  startY: number
  origin: Map<string, FormField['rect']>
  annOrigin?: Annotation['rect']
  annPoints?: PdfPoint[]
  pageIndex: number
  drawStart?: { x: number; y: number }
  inkScreen?: { x: number; y: number }[]
  historyPushed?: boolean
}

const FIELD_TOOLS: ToolMode[] = [
  'text',
  'dropdown',
  'listbox',
  'checkbox',
  'radio',
  'signature',
  'button',
]
const ANN_TOOLS: ToolMode[] = [
  'highlight',
  'note',
  'flag',
  'underline',
  'strike',
  'rect',
  'ellipse',
  'arrow',
  'stamp',
  'textbox',
  'redact',
]
const HANDLES: Handle[] = ['nw', 'ne', 'sw', 'se']
/** Default click size for checkbox/radio (PDF points / screen px at zoom 1). */
const TOGGLE_SIZE = 20

/** Keep checkbox/radio widgets square while resizing from a corner handle. */
function squareResizeScreen(
  screen: { left: number; top: number; width: number; height: number },
  handle: Handle,
  sdx: number,
  sdy: number,
  min = 10,
): { left: number; top: number; width: number; height: number } {
  let left = screen.left
  let top = screen.top
  let w = screen.width
  let h = screen.height
  if (handle.includes('e')) w = Math.max(min, screen.width + sdx)
  if (handle.includes('s')) h = Math.max(min, screen.height + sdy)
  if (handle.includes('w')) {
    w = Math.max(min, screen.width - sdx)
    left = screen.left + sdx
  }
  if (handle.includes('n')) {
    h = Math.max(min, screen.height - sdy)
    top = screen.top + sdy
  }
  const side = Math.max(min, Math.abs(sdx) >= Math.abs(sdy) ? w : h)
  if (handle.includes('w')) left = screen.left + screen.width - side
  if (handle.includes('n')) top = screen.top + screen.height - side
  if (!handle.includes('w')) left = screen.left
  if (!handle.includes('n')) top = screen.top
  return { left, top, width: side, height: side }
}

function pdfPointToScreen(p: PdfPoint, pageH: number, scale: number) {
  return { x: p.x * scale, y: (pageH - p.y) * scale }
}

function screenToPdfPoint(x: number, y: number, pageH: number, scale: number): PdfPoint {
  return { x: x / scale, y: pageH - y / scale }
}

function pointsBBox(pts: PdfPoint[]): PdfRect {
  if (!pts.length) return { x: 0, y: 0, width: 2, height: 2 }
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  return {
    x: minX,
    y: minY,
    width: Math.max(2, maxX - minX),
    height: Math.max(2, maxY - minY),
  }
}

function annTypeFromTool(tool: ToolMode): AnnotationType {
  if (tool === 'flag') return 'note'
  return tool as AnnotationType
}

function fitRectOnPage(rect: PdfRect, pageW: number, pageH: number): PdfRect {
  const width = Math.min(Math.max(12, rect.width), Math.max(12, pageW - 12))
  const height = Math.min(Math.max(12, rect.height), Math.max(12, pageH - 12))
  const x = Math.min(Math.max(4, rect.x), Math.max(4, pageW - width - 4))
  const y = Math.min(Math.max(4, rect.y), Math.max(4, pageH - height - 4))
  return { x, y, width, height }
}

function defaultAnnColor(type: AnnotationType): string {
  const map: Partial<Record<AnnotationType, string>> = {
    highlight: '#ffe066',
    note: '#fff3bf',
    underline: '#e03131',
    strike: '#e03131',
    rect: '#1971c2',
    ellipse: '#1971c2',
    arrow: '#1971c2',
    stamp: '#2f9e44',
    textbox: '#ffffff',
    redact: '#000000',
    ink: '#1971c2',
  }
  return map[type] ?? '#ffe066'
}

function buttonFillTitle(action: FormField['buttonAction'] | undefined): string {
  switch (action) {
    case 'print':
      return 'Drucken'
    case 'save':
      return 'Speichern'
    case 'reset':
      return 'Felder zurücksetzen'
    case 'calculate':
      return 'Berechnung ausführen'
    default:
      return 'Schaltfläche ohne Aktion'
  }
}

function annVisualClass(ann: Annotation): string {
  if (ann.type === 'note') return noteStyleOf(ann) === 'flag' ? ' note flag' : ' note'
  if (ann.type === 'textbox') return ' textbox'
  if (ann.type === 'stamp') return ' stamp'
  return ''
}

function annPlaceholder(ann: Annotation): string {
  if (ann.type === 'textbox') return 'Text…'
  if (noteStyleOf(ann) === 'flag') return 'Kommentar…'
  return 'Notiz…'
}

function AnnInlineText({
  annId,
  text,
  placeholder,
  editing,
  onChange,
  onDone,
}: {
  annId: string
  text: string
  placeholder: string
  editing: boolean
  onChange: (text: string) => void
  onDone: () => void
}) {
  if (!editing) {
    return (
      <span className={`ann-text${text.trim() ? '' : ' is-placeholder'}`}>
        {text.trim() ? text : placeholder}
      </span>
    )
  }
  return (
    <textarea
      className="ann-editor"
      data-ann-id={annId}
      value={text}
      placeholder={placeholder}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}

export default function PdfCanvas({
  data,
  pageSizes,
  fields,
  annotations,
  selectedIds,
  selectedAnnotationId,
  tool,
  zoom,
  viewRotation,
  snapToGrid,
  gridSize,
  authorName,
  showFieldHints = true,
  scrollToPage,
  searchHits = [],
  activeSearchIndex = -1,
  onSelectSearchHit,
  onSelect,
  onSelectAnnotation,
  onChangeFields,
  onChangeAnnotations,
  onPlaceFavorite,
  consumePlaceFavorite,
  onPageVisible,
  onViewportChange,
  onDeleteSelected,
  onCopySelected,
  onPasteSelected,
  onDuplicateSelected,
  onShowFieldProps,
  onShowAnnProps,
  analyzeRequestId = 0,
  analyzePageIndex = 0,
  fieldSuggestions = [],
  onFieldSuggestions,
  onToggleSuggestion,
  onButtonAction,
  onPlaced,
}: Props) {
  const [pageCount, setPageCount] = useState(0)
  const [gridsVersion, setGridsVersion] = useState(0)
  const [outputScale, setOutputScale] = useState(() => canvasOutputScale())
  const lastAnalyzedRequestRef = useRef(0)
  const pdfDocRef = useRef<pdfjs.PDFDocumentProxy | null>(null)
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([])
  const pageRefs = useRef<(HTMLDivElement | null)[]>([])
  const lineGridsRef = useRef<PageLineGrid[]>([])
  const activeHitRef = useRef<HTMLDivElement | null>(null)
  const drag = useRef<DragState | null>(null)
  const [drawPreview, setDrawPreview] = useState<{
    pageIndex: number
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  const [inkPreview, setInkPreview] = useState<{
    pageIndex: number
    points: { x: number; y: number }[]
  } | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null)
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null)
  const [snapGuides, setSnapGuides] = useState<{
    pageIndex: number
    guides: SnapGuide[]
  } | null>(null)
  const fieldsRef = useRef(fields)
  const annsRef = useRef(annotations)
  const selectedIdsRef = useRef(selectedIds)
  const editingIdRef = useRef(editingId)
  const editingAnnIdRef = useRef(editingAnnId)
  const annPress = useRef<{ id: string; x: number; y: number; handle: boolean } | null>(null)
  const textHistFor = useRef<string | null>(null)
  fieldsRef.current = fields
  annsRef.current = annotations
  selectedIdsRef.current = selectedIds
  editingIdRef.current = editingId
  editingAnnIdRef.current = editingAnnId

  useEffect(() => {
    const syncScale = () => {
      const next = canvasOutputScale()
      setOutputScale((prev) => (prev === next ? prev : next))
    }
    syncScale()
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    mq.addEventListener('change', syncScale)
    window.addEventListener('resize', syncScale)
    return () => {
      mq.removeEventListener('change', syncScale)
      window.removeEventListener('resize', syncScale)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    let localDoc: pdfjs.PDFDocumentProxy | null = null
    void (async () => {
      try {
        const pdf = await pdfjs.getDocument({
          data: data.slice(0),
          useSystemFonts: true,
          isEvalSupported: false,
        } as Parameters<typeof pdfjs.getDocument>[0]).promise
        localDoc = pdf
        if (cancelled) {
          void pdf.destroy()
          return
        }
        pdfDocRef.current = pdf
        lineGridsRef.current = []
        setPageCount(pdf.numPages)
        // Wait for React to mount <canvas> nodes (Nautilus/cold open used to paint white).
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
        if (cancelled) return

        const renderPageAt = async (pageNumber: number) => {
          const page = await pdf.getPage(pageNumber)
          if (cancelled) return
          const cssViewport = page.getViewport({ scale: zoom })
          const viewport = page.getViewport({ scale: zoom * outputScale })
          let canvas = canvasRefs.current[pageNumber - 1]
          if (!canvas) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
            if (cancelled) return
            canvas = canvasRefs.current[pageNumber - 1]
          }
          if (!canvas) return
          const ctx = canvas.getContext('2d')
          if (!ctx) return
          canvas.width = Math.max(1, Math.floor(viewport.width))
          canvas.height = Math.max(1, Math.floor(viewport.height))
          canvas.style.width = `${cssViewport.width}px`
          canvas.style.height = `${cssViewport.height}px`
          // Own HTML overlays draw fields; skip pdf.js widget appearances
          // so saved values are not shown twice (canvas + overlay).
          await page.render({
            canvasContext: ctx,
            viewport,
            annotationMode: pdfjs.AnnotationMode.DISABLE,
          }).promise
        }

        // First page immediately so the window is usable; remaining pages after.
        if (pdf.numPages >= 1) await renderPageAt(1)
        for (let i = 2; i <= pdf.numPages; i++) {
          if (cancelled) return
          await renderPageAt(i)
          if (i % 2 === 0) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
          }
        }

        // Table-line grid after first paint — must not block page rendering.
        const grids: PageLineGrid[] = []
        for (let i = 1; i <= pdf.numPages; i++) {
          if (cancelled) return
          try {
            const page = await pdf.getPage(i)
            const baseViewport = page.getViewport({ scale: 1 })
            const opList = await page.getOperatorList()
            grids[i - 1] = extractLineGrid(opList.fnArray, opList.argsArray, pdfjs.OPS, {
              width: baseViewport.width,
              height: baseViewport.height,
            })
          } catch {
            grids[i - 1] = { xs: [], ys: [], cellFills: [], underlines: [] }
          }
        }
        if (!cancelled) {
          lineGridsRef.current = grids
          setGridsVersion((v) => v + 1)
        }
      } catch (err) {
        console.warn('PDF-Seite konnte nicht gerendert werden:', err)
      }
    })()
    return () => {
      cancelled = true
      if (localDoc) {
        if (pdfDocRef.current === localDoc) pdfDocRef.current = null
        void localDoc.destroy()
      }
    }
  }, [data, zoom, outputScale])

  useEffect(() => {
    if (!analyzeRequestId || !onFieldSuggestions) return
    // One suggestion pass per Analyse-click — never revive the banner on zoom/re-render.
    if (analyzeRequestId === lastAnalyzedRequestRef.current) return
    const grids = lineGridsRef.current
    const gridsReady = grids.filter(
      (g) => g && (g.xs.length >= 2 || (g.cellFills?.length ?? 0) > 0),
    ).length
    if (!grids.length || gridsReady === 0) {
      // Grids still loading — gridsVersion bump will retry.
      return
    }
    let cancelled = false
    void (async () => {
      const all: { pageIndex: number; rect: PdfRect }[] = []
      for (let pageIndex = 0; pageIndex < grids.length; pageIndex++) {
        if (cancelled) return
        const grid = grids[pageIndex]
        if (!grid || (grid.xs.length < 2 && (grid.cellFills?.length ?? 0) < 1)) continue
        const existing = fieldsRef.current
          .filter((f) => f.pageIndex === pageIndex)
          .map((f) => f.rect)
        let labeled: { x: number; y: number; width: number; height: number; text: string }[] =
          []
        try {
          const page = await pdfDocRef.current?.getPage(pageIndex + 1)
          if (page) {
            const text = await page.getTextContent()
            labeled = text.items
              .map((item) => {
                if (!('str' in item) || !item.str?.trim()) return null
                const t = item.transform
                const x = Number(t[4])
                const y = Number(t[5])
                const fontHeight = Math.abs(Number(t[3]) || Number(t[0]) || 10)
                const width = Math.max(
                  4,
                  Number(item.width) || item.str.length * fontHeight * 0.5,
                )
                return {
                  x,
                  y: y - fontHeight * 0.2,
                  width,
                  height: fontHeight * 1.1,
                  text: item.str.trim(),
                }
              })
              .filter((v): v is NonNullable<typeof v> => !!v)
          }
        } catch {
          /* text filter optional */
        }
        if (cancelled) return
        const cells = suggestEmptyCells(grid, { existing, labeledTexts: labeled })
        for (const rect of cells) all.push({ pageIndex, rect })
      }
      if (cancelled) return
      lastAnalyzedRequestRef.current = analyzeRequestId
      onFieldSuggestions(all)
    })()
    return () => {
      cancelled = true
    }
  }, [analyzeRequestId, analyzePageIndex, onFieldSuggestions, gridsVersion])

  useEffect(() => {
    if (scrollToPage == null) return
    pageRefs.current[scrollToPage]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [scrollToPage])

  useEffect(() => {
    if (activeSearchIndex < 0) return
    activeHitRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeSearchIndex, searchHits, zoom])

  useEffect(() => {
    if (!onPageVisible) return
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const idx = Number((e.target as HTMLElement).dataset.page)
          if (!Number.isNaN(idx)) onPageVisible(idx)
        }
      },
      { threshold: 0.4 },
    )
    pageRefs.current.forEach((el, i) => {
      if (!el) return
      el.dataset.page = String(i)
      obs.observe(el)
    })
    return () => obs.disconnect()
  }, [pageCount, pageSizes.length, onPageVisible])

  useEffect(() => {
    if (!onViewportChange) return
    const pagesRoot = pageRefs.current.find(Boolean)?.parentElement
    const pane =
      (pagesRoot?.closest('.canvas-pane') as HTMLElement | null) ??
      (document.querySelector('.canvas-pane') as HTMLElement | null)
    if (!pane) return

    let raf = 0
    const measure = () => {
      raf = 0
      const paneRect = pane.getBoundingClientRect()
      const slices: { pageIndex: number; topRatio: number; bottomRatio: number }[] = []
      pageRefs.current.forEach((el, i) => {
        if (!el) return
        const r = el.getBoundingClientRect()
        if (r.height <= 0) return
        const visibleTop = Math.max(r.top, paneRect.top)
        const visibleBottom = Math.min(r.bottom, paneRect.bottom)
        if (visibleBottom <= visibleTop + 1) return
        const topRatio = (visibleTop - r.top) / r.height
        const bottomRatio = (visibleBottom - r.top) / r.height
        slices.push({
          pageIndex: i,
          topRatio: Math.max(0, Math.min(1, topRatio)),
          bottomRatio: Math.max(0, Math.min(1, bottomRatio)),
        })
      })
      onViewportChange(slices)
    }
    const schedule = () => {
      if (raf) return
      raf = requestAnimationFrame(measure)
    }

    schedule()
    pane.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      if (raf) cancelAnimationFrame(raf)
      pane.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [onViewportChange, pageCount, pageSizes.length, zoom, viewRotation, data])

  const localPoint = (pageIndex: number, clientX: number, clientY: number) => {
    const el = pageRefs.current[pageIndex]
    if (!el) return { x: 0, y: 0 }
    const r = el.getBoundingClientRect()
    return { x: clientX - r.left, y: clientY - r.top }
  }

  const snap = useCallback(
    (rect: PdfRect, pageIndex: number, excludeIds: string[] = []) => {
      const others = fieldsRef.current
        .filter((f) => f.pageIndex === pageIndex && !excludeIds.includes(f.id))
        .map((f) => f.rect)
      const result = snapFieldPlacement(rect, others, {
        enabled: snapToGrid,
        tolerance: 4,
        gridSize,
        gridEnabled: snapToGrid,
        snapRect,
      })
      return result
    },
    [gridSize, snapToGrid],
  )

  /** Prefer fitting into a detected table cell (with inset), then edge/grid snap. */
  const placeInCell = useCallback(
    (rect: PdfRect, pageIndex: number, excludeIds: string[] = []) => {
      const grid = lineGridsRef.current[pageIndex]
      const fitted = grid
        ? fitRectToCell(rect, grid, {
            inset: 1.5,
            maxCellWidth: 280,
            maxCellHeight: 42,
            maxSizeRatio: 2.2,
          })
        : null
      return snap(fitted ?? rect, pageIndex, excludeIds)
    },
    [snap],
  )

  const commitFields = useCallback(
    (next: FormField[], options?: { history?: boolean }) => onChangeFields(next, options),
    [onChangeFields],
  )
  const pushDragHistory = (d: DragState) => {
    if (d.historyPushed) return { history: false }
    d.historyPushed = true
    return { history: true }
  }
  const commitAnns = useCallback(
    (next: Annotation[], options?: { history?: boolean }) => onChangeAnnotations(next, options),
    [onChangeAnnotations],
  )

  const setAnnText = useCallback(
    (id: string, text: string) => {
      const history = textHistFor.current !== id
      textHistFor.current = id
      onChangeAnnotations(
        annsRef.current.map((a) => (a.id === id ? { ...a, text } : a)),
        { history },
      )
    },
    [onChangeAnnotations],
  )

  useEffect(() => {
    if (!editingAnnId) {
      textHistFor.current = null
      return
    }
    const el = document.querySelector<HTMLTextAreaElement>(
      `textarea.ann-editor[data-ann-id="${editingAnnId}"]`,
    )
    if (!el || document.activeElement === el) return
    el.focus()
    const n = el.value.length
    el.setSelectionRange(n, n)
  }, [editingAnnId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (editingIdRef.current) return
      if (e.key === 'Escape') setCtxMenu(null)
      const ids = selectedIdsRef.current
      if (!ids.length) return
      const step = e.shiftKey ? gridSize : 1
      let dx = 0
      let dy = 0
      if (e.key === 'ArrowLeft') dx = -step
      else if (e.key === 'ArrowRight') dx = step
      else if (e.key === 'ArrowUp') dy = step
      else if (e.key === 'ArrowDown') dy = -step
      else return
      e.preventDefault()
      commitFields(
        fieldsRef.current.map((f) =>
          ids.includes(f.id)
            ? { ...f, rect: { ...f.rect, x: f.rect.x + dx, y: f.rect.y + dy } }
            : f,
        ),
      )
    }
    const closeMenu = () => setCtxMenu(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', closeMenu)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', closeMenu)
    }
  }, [commitFields, gridSize])

  const openFieldMenu = (e: ReactMouseEvent, field: FormField) => {
    e.preventDefault()
    e.stopPropagation()
    if (!selectedIds.includes(field.id)) onSelect([field.id])
    onSelectAnnotation(null)
    setCtxMenu({ x: e.clientX, y: e.clientY, kind: 'field', fieldId: field.id })
  }

  const openAnnMenu = (e: ReactMouseEvent, ann: Annotation) => {
    e.preventDefault()
    e.stopPropagation()
    onSelectAnnotation(ann.id)
    onSelect([])
    setCtxMenu({ x: e.clientX, y: e.clientY, kind: 'ann', annId: ann.id })
  }

  const makeField = (
    type: FormField['type'],
    pageIndex: number,
    rect: FormField['rect'],
  ): FormField => {
    const names = fieldsRef.current.map((f) => f.name)
    const name = defaultFieldName(type, names)
    const placed = placeInCell(rect, pageIndex)
    setSnapGuides(placed.guides.length ? { pageIndex, guides: placed.guides } : null)
    return {
      ...DEFAULT_FIELD,
      id: createFieldId(),
      name,
      type,
      pageIndex,
      rect: placed.rect,
      tabOrder: fieldsRef.current.length + 1,
      radioGroup: type === 'radio' ? 'Gruppe1' : '',
      exportValue: type === 'radio' ? name : type === 'checkbox' ? 'Yes' : '',
      multiline: type === 'listbox',
      options: type === 'dropdown' || type === 'listbox' ? ['Option 1', 'Option 2'] : [],
    }
  }

  const makeAnnotation = (
    type: AnnotationType,
    pageIndex: number,
    rect: Annotation['rect'],
    text = '',
    noteStyle?: Annotation['noteStyle'],
  ): Annotation => ({
    id: createAnnotationId(),
    type,
    pageIndex,
    rect: snap(rect, pageIndex).rect,
    color: noteStyle === 'flag' ? NOTE_FLAG_COLOR : defaultAnnColor(type),
    text,
    author: authorName,
    createdAt: new Date().toISOString(),
    points: [],
    strokeWidth: type === 'underline' || type === 'strike' ? 2 : type === 'stamp' ? 2 : 2,
    stampKind: type === 'stamp' ? 'approved' : 'custom',
    fillOpacity: defaultFillOpacity(type),
    arrowHead: 'triangle',
    noteStyle: type === 'note' ? (noteStyle === 'flag' ? 'flag' : 'box') : undefined,
  })

  const onPointerDownField = (e: React.PointerEvent, field: FormField, handle?: Handle) => {
    e.stopPropagation()
    e.preventDefault()
    onSelectAnnotation(null)

    if (tool === 'fill') {
      if (field.readOnly) return
      onSelect([field.id])
      if (field.type === 'checkbox') {
        commitFields(fieldsRef.current.map((x) => (x.id === field.id ? { ...x, checked: !x.checked } : x)))
      } else if (field.type === 'radio') {
        commitFields(
          fieldsRef.current.map((x) =>
            x.radioGroup === field.radioGroup ? { ...x, checked: x.id === field.id } : x,
          ),
        )
      } else if (field.type === 'signature') {
        const val = authorName.trim() || 'Unterschrieben'
        commitFields(fieldsRef.current.map((x) => (x.id === field.id ? { ...x, value: val } : x)))
      } else if (field.type === 'text' || field.type === 'dropdown' || field.type === 'listbox') {
        setEditingId(field.id)
      } else if (field.type === 'button') {
        onButtonAction?.(field)
      }
      return
    }

    const additive = e.shiftKey || e.metaKey || e.ctrlKey
    let ids = selectedIds
    if (!selectedIds.includes(field.id)) {
      ids = additive ? [...selectedIds, field.id] : [field.id]
      onSelect(ids)
    }
    const origin = new Map<string, FormField['rect']>()
    for (const f of fieldsRef.current) {
      if (ids.includes(f.id)) origin.set(f.id, { ...f.rect })
    }
    drag.current = {
      kind: handle ? 'resize' : 'move',
      ids,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      origin,
      pageIndex: field.pageIndex,
    }
  }

  const onPointerDownAnn = (e: React.PointerEvent, ann: Annotation, handle?: Handle) => {
    e.stopPropagation()
    annPress.current = { id: ann.id, x: e.clientX, y: e.clientY, handle: !!handle }
    const typingHere =
      editingAnnIdRef.current === ann.id &&
      (ann.type === 'note' || ann.type === 'textbox') &&
      !handle
    if (typingHere) return
    e.preventDefault()
    onSelect([])
    onSelectAnnotation(ann.id)
    // Allow move/resize in any tool (except fill for accidental drags while filling forms).
    if (tool === 'fill' && !handle) return
    const pts = ann.type === 'ink' ? ann.points.map((p) => ({ ...p })) : undefined
    drag.current = {
      kind: handle && ann.type !== 'ink' ? 'resize-ann' : 'move-ann',
      ids: [],
      annId: ann.id,
      handle: ann.type === 'ink' ? undefined : handle,
      startX: e.clientX,
      startY: e.clientY,
      origin: new Map(),
      annOrigin: { ...ann.rect },
      annPoints: pts,
      pageIndex: ann.pageIndex,
    }
  }

  const onPointerDownPage = (e: React.PointerEvent, pageIndex: number) => {
    if (e.button !== 0) return
    const pt = localPoint(pageIndex, e.clientX, e.clientY)
    setEditingId(null)
    setEditingAnnId(null)

    if (onPlaceFavorite && tool === 'select') {
      const pageH = pageSizes[pageIndex]?.height ?? 842
      const fav = onPlaceFavorite
      const small = fav.type === 'checkbox' || fav.type === 'radio'
      const width = small ? TOGGLE_SIZE : 140
      const height = small ? TOGGLE_SIZE : fav.multiline ? 48 : 22
      const rect = placeInCell(
        screenRectToPdf(
          { left: pt.x, top: pt.y, width: width * zoom, height: height * zoom },
          pageH,
          zoom,
        ),
        pageIndex,
      ).rect
      const names = fieldsRef.current.map((f) => f.name)
      const draft: FormField = {
        ...DEFAULT_FIELD,
        ...fav,
        id: createFieldId(),
        name: fav.name,
        placeholder: fav.placeholder || '',
        pageIndex,
        rect,
        value: '',
        checked: false,
        tabOrder: fieldsRef.current.length + 1,
      }
      const next = normalizeFieldsForPdf([draft], names)[0] ?? draft
      if (names.includes(next.name)) {
        next.name = defaultFieldName(fav.type, names)
      }
      commitFields([...fieldsRef.current, next])
      onSelect([next.id])
      consumePlaceFavorite?.()
      return
    }

    if (tool === 'select' || tool === 'fill') {
      onSelect([])
      onSelectAnnotation(null)
      return
    }

    if (tool === 'ink') {
      drag.current = {
        kind: 'ink',
        ids: [],
        startX: e.clientX,
        startY: e.clientY,
        origin: new Map(),
        pageIndex,
        inkScreen: [pt],
      }
      setInkPreview({ pageIndex, points: [pt] })
      return
    }

    drag.current = {
      kind: 'draw',
      ids: [],
      startX: e.clientX,
      startY: e.clientY,
      origin: new Map(),
      pageIndex,
      drawStart: pt,
    }
    setDrawPreview({ pageIndex, left: pt.x, top: pt.y, width: 0, height: 0 })
  }

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = drag.current
      if (!d) return
      const pageH = pageSizes[d.pageIndex]?.height ?? 842
      const dx = (e.clientX - d.startX) / zoom
      const dy = (e.clientY - d.startY) / zoom

      if (d.kind === 'ink' && d.inkScreen) {
        const pt = localPoint(d.pageIndex, e.clientX, e.clientY)
        d.inkScreen.push(pt)
        setInkPreview({ pageIndex: d.pageIndex, points: [...d.inkScreen] })
        return
      }

      if (d.kind === 'draw' && d.drawStart) {
        const pt = localPoint(d.pageIndex, e.clientX, e.clientY)
        setDrawPreview({
          pageIndex: d.pageIndex,
          left: Math.min(d.drawStart.x, pt.x),
          top: Math.min(d.drawStart.y, pt.y),
          width: Math.abs(pt.x - d.drawStart.x),
          height: Math.abs(pt.y - d.drawStart.y),
        })
        return
      }

      if (d.kind === 'move' || d.kind === 'resize') {
        const moveDx = dx
        const moveDy = -dy
        // Follow the pointer 1:1 while dragging. Snap only on release, otherwise
        // fields jump a few pixels whenever they graze another edge or the grid.
        setSnapGuides(null)
        commitFields(
          fieldsRef.current.map((f) => {
            if (!d.ids.includes(f.id)) return f
            const o = d.origin.get(f.id)
            if (!o) return f
            if (d.kind === 'move') {
              return { ...f, rect: { ...o, x: o.x + moveDx, y: o.y + moveDy } }
            }
            if (!d.handle) return f
            const screen = pdfRectToScreen(o, pageH, 1)
            const sdx = (e.clientX - d.startX) / zoom
            const sdy = (e.clientY - d.startY) / zoom
            let left = screen.left
            let top = screen.top
            let w = screen.width
            let h = screen.height
            if (f.type === 'checkbox' || f.type === 'radio') {
              ;({ left, top, width: w, height: h } = squareResizeScreen(screen, d.handle, sdx, sdy))
            } else {
              if (d.handle.includes('e')) w = Math.max(8, screen.width + sdx)
              if (d.handle.includes('s')) h = Math.max(8, screen.height + sdy)
              if (d.handle.includes('w')) {
                w = Math.max(8, screen.width - sdx)
                left = screen.left + sdx
              }
              if (d.handle.includes('n')) {
                h = Math.max(8, screen.height - sdy)
                top = screen.top + sdy
              }
            }
            const raw = screenRectToPdf({ left, top, width: w, height: h }, pageH, 1)
            return { ...f, rect: raw }
          }),
          pushDragHistory(d),
        )
        return
      }

      if ((d.kind === 'move-ann' || d.kind === 'resize-ann') && d.annId && d.annOrigin) {
        const ann = annsRef.current.find((a) => a.id === d.annId)
        if (!ann) return
        const o = d.annOrigin
        let rect = o
        let points = ann.points
        if (d.kind === 'move-ann') {
          rect = { ...o, x: o.x + dx, y: o.y - dy }
          if (ann.type === 'ink' && d.annPoints) {
            points = d.annPoints.map((p) => ({ x: p.x + dx, y: p.y - dy }))
          }
        } else if (d.handle) {
          const screen = pdfRectToScreen(o, pageH, 1)
          let left = screen.left
          let top = screen.top
          let w = screen.width
          let h = screen.height
          const sdx = (e.clientX - d.startX) / zoom
          const sdy = (e.clientY - d.startY) / zoom
          if (d.handle.includes('e')) w = Math.max(8, screen.width + sdx)
          if (d.handle.includes('s')) h = Math.max(8, screen.height + sdy)
          if (d.handle.includes('w')) {
            w = Math.max(8, screen.width - sdx)
            left = screen.left + sdx
          }
          if (d.handle.includes('n')) {
            h = Math.max(8, screen.height - sdy)
            top = screen.top + sdy
          }
          rect = screenRectToPdf({ left, top, width: w, height: h }, pageH, 1)
        }
        commitAnns(
          annsRef.current.map((a) =>
            a.id === d.annId ? { ...a, rect, points: ann.type === 'ink' ? points : a.points } : a,
          ),
          pushDragHistory(d),
        )
      }
    }

    const startAnnEditFromClick = (
      e: PointerEvent,
      press: { id: string; x: number; y: number; handle: boolean } | null,
    ) => {
      if (!press || press.handle) return
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) return
      const ann = annsRef.current.find((a) => a.id === press.id)
      if (!ann || (ann.type !== 'note' && ann.type !== 'textbox')) return
      setEditingAnnId(ann.id)
    }

    const onUp = (e: PointerEvent) => {
      const d = drag.current
      const press = annPress.current
      annPress.current = null
      if (!d) {
        startAnnEditFromClick(e, press)
        return
      }

      const pageH = pageSizes[d.pageIndex]?.height ?? 842

      if (d.kind === 'ink' && d.inkScreen && d.inkScreen.length > 0) {
        const pdfPts = d.inkScreen.map((p) => screenToPdfPoint(p.x, p.y, pageH, zoom))
        const rect = snap(pointsBBox(pdfPts), d.pageIndex).rect
        const ann: Annotation = {
          ...makeAnnotation('ink', d.pageIndex, rect),
          points: pdfPts,
        }
        commitAnns([...annsRef.current, ann])
        onSelect([])
        onSelectAnnotation(ann.id)
        setInkPreview(null)
        onPlaced?.()
      } else if (d.kind === 'draw' && d.drawStart) {
        const pt = localPoint(d.pageIndex, e.clientX, e.clientY)
        let left = Math.min(d.drawStart.x, pt.x)
        let top = Math.min(d.drawStart.y, pt.y)
        let width = Math.abs(pt.x - d.drawStart.x)
        let height = Math.abs(pt.y - d.drawStart.y)

        if (FIELD_TOOLS.includes(tool)) {
          const small = tool === 'checkbox' || tool === 'radio'
          if (small) {
            if (width < 8 && height < 8) {
              width = TOGGLE_SIZE * zoom
              height = TOGGLE_SIZE * zoom
            } else {
              const side = Math.max(TOGGLE_SIZE * zoom * 0.75, Math.max(width, height))
              width = side
              height = side
            }
          } else {
            if (width < 8) width = 120 * zoom
            if (height < 8) height = (tool === 'listbox' ? 64 : 22) * zoom
          }
          const type = tool as FormField['type']
          const field = makeField(type, d.pageIndex, screenRectToPdf({ left, top, width, height }, pageH, zoom))
          commitFields([...fieldsRef.current, field])
          onSelect([field.id])
          onSelectAnnotation(null)
          onPlaced?.()
        } else if (ANN_TOOLS.includes(tool)) {
          const tiny = width < 18 && height < 18
          const type = annTypeFromTool(tool)
          let noteStyle: Annotation['noteStyle']
          if (tool === 'flag' || (tool === 'note' && tiny)) {
            noteStyle = 'flag'
            if (tiny) {
              left = d.drawStart.x
              top = d.drawStart.y
              width = 176 * zoom
              height = 72 * zoom
            } else {
              width = Math.max(width, 140 * zoom)
              height = Math.max(height, 56 * zoom)
            }
          } else if (tool === 'note' || tool === 'textbox') {
            if (width < 8) width = 150 * zoom
            if (height < 8) height = (tool === 'note' ? 56 : 32) * zoom
            if (tool === 'note') noteStyle = 'box'
          } else {
            if (width < 8) width = 80 * zoom
            if (height < 8) height = (tool === 'arrow' ? 48 : 24) * zoom
          }
          const pageW = pageSizes[d.pageIndex]?.width ?? 595
          let pdfRect = screenRectToPdf({ left, top, width, height }, pageH, zoom)
          if (type === 'note' || type === 'textbox') pdfRect = fitRectOnPage(pdfRect, pageW, pageH)
          const ann = makeAnnotation(type, d.pageIndex, pdfRect, '', noteStyle)
          commitAnns([...annsRef.current, ann])
          onSelect([])
          onSelectAnnotation(ann.id)
          if (type === 'note' || type === 'textbox') setEditingAnnId(ann.id)
          onPlaced?.()
        }
        setDrawPreview(null)
      } else if (d.kind === 'move' || d.kind === 'resize') {
        const moved = Math.hypot(e.clientX - d.startX, e.clientY - d.startY)
        if (moved < 3) {
          commitFields(
            fieldsRef.current.map((f) => {
              const o = d.origin.get(f.id)
              return o ? { ...f, rect: { ...o } } : f
            }),
            { history: false },
          )
        } else {
          // Manual resize/move must keep the user size — never re-fit into a table cell.
          commitFields(
            fieldsRef.current.map((f) => {
              if (!d.ids.includes(f.id)) return f
              const placed = snap(f.rect, d.pageIndex, d.ids)
              return { ...f, rect: placed.rect }
            }),
            { history: false },
          )
        }
      } else if ((d.kind === 'move-ann' || d.kind === 'resize-ann') && d.annId) {
        const moved = Math.hypot(e.clientX - d.startX, e.clientY - d.startY)
        if (moved < 3 && d.annOrigin) {
          commitAnns(
            annsRef.current.map((a) =>
              a.id === d.annId
                ? { ...a, rect: { ...d.annOrigin! }, points: d.annPoints ?? a.points }
                : a,
            ),
            { history: false },
          )
        } else {
          commitAnns(
            annsRef.current.map((a) =>
              a.id === d.annId ? { ...a, rect: snap(a.rect, d.pageIndex).rect } : a,
            ),
            { history: false },
          )
        }
        if (d.kind === 'move-ann') startAnnEditFromClick(e, press)
      }

      setSnapGuides(null)
      drag.current = null
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [
    authorName,
    commitAnns,
    commitFields,
    gridSize,
    onPlaced,
    onSelect,
    onSelectAnnotation,
    pageSizes,
    placeInCell,
    snap,
    snapToGrid,
    tool,
    zoom,
  ])

  const pages = Array.from({ length: pageCount || pageSizes.length }, (_, i) => i)
  const ctxAnn =
    ctxMenu?.kind === 'ann' && ctxMenu.annId
      ? annotations.find((a) => a.id === ctxMenu.annId) ?? null
      : null

  const renderAnn = (a: Annotation, pageH: number) => {
    const ann = withAnnotationDefaults(a)
    const screen = pdfRectToScreen(ann.rect, pageH, zoom)
    const selected = selectedAnnotationId === ann.id
    const type = ann.type
    const sw = Math.max(1, ann.strokeWidth)
    const fillA = Math.max(0, Math.min(1, ann.fillOpacity))
    const hex = ann.color || '#1971c2'
    const flag = type === 'note' && noteStyleOf(ann) === 'flag'
    const editing = editingAnnId === ann.id
    const showCallout = !flag || editing || selected || ann.text.trim().length > 0
    const style: CSSProperties = {
      left: screen.left,
      top: screen.top,
      width: screen.width,
      height: screen.height,
    }
    if (type === 'highlight') {
      const alpha = Math.round(fillA * 255)
        .toString(16)
        .padStart(2, '0')
      style.background = `${hex}${alpha}`
      style.border = 'none'
    } else if (flag) {
      style.background = 'transparent'
      style.border = 'none'
      style.boxShadow = 'none'
    } else if (type === 'note' || type === 'textbox') style.background = ann.color || '#fff3bf'
    else if (type === 'redact') style.background = ann.color
    else if (type === 'underline') {
      style.borderBottom = `${sw}px solid ${hex}`
      style.background = 'transparent'
      style.borderTop = 'none'
      style.borderLeft = 'none'
      style.borderRight = 'none'
    } else if (type === 'strike') {
      style.background = `linear-gradient(transparent 45%, ${hex} 45%, ${hex} 55%, transparent 55%)`
      style.border = 'none'
    } else if (type === 'rect') {
      style.background = fillA > 0 ? `${hex}${Math.round(fillA * 255).toString(16).padStart(2, '0')}` : 'transparent'
      style.border = `${sw}px solid ${hex}`
    } else if (type === 'ellipse') {
      style.background = fillA > 0 ? `${hex}${Math.round(fillA * 255).toString(16).padStart(2, '0')}` : 'transparent'
      style.border = `${sw}px solid ${hex}`
      style.borderRadius = '50%'
    } else if (type === 'arrow') {
      style.background = 'transparent'
      style.border = 'none'
      style.overflow = 'visible'
    } else if (type === 'stamp') {
      style.background = `${hex}22`
      style.border = `${sw}px solid ${hex}`
      style.color = hex
      style.fontWeight = 700
      style.fontSize = 11
    } else if (type === 'ink') {
      style.background = 'transparent'
      style.border = selected ? '1px dashed rgba(0,0,0,0.25)' : 'none'
      style.overflow = 'visible'
    }

    return (
      <div
        key={ann.id}
        className={`ann-box${selected ? ' selected' : ''}${annVisualClass(ann)}${flag && showCallout ? ' open' : ''}${type === 'arrow' || type === 'rect' || type === 'ellipse' ? ' ann-shape' : ''}`}
        style={style}
        onPointerDown={(ev) => onPointerDownAnn(ev, ann)}
        onContextMenu={(ev) => openAnnMenu(ev, ann)}
        onDoubleClick={(ev) => {
          ev.stopPropagation()
          if (type === 'note' || type === 'textbox') {
            setEditingAnnId(ann.id)
            return
          }
          if (type === 'stamp' && ann.stampKind === 'custom') {
            const t = prompt('Stempeltext:', ann.text || 'STEMPEL')
            if (t != null) {
              commitAnns(annsRef.current.map((x) => (x.id === ann.id ? { ...x, text: t } : x)))
            }
          }
        }}
      >
        {type === 'arrow' && screen.width > 1 && screen.height > 1 && (
          <svg
            className="ann-arrow-svg"
            width={Math.max(1, screen.width)}
            height={Math.max(1, screen.height)}
            style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
          >
            {(() => {
              const { x1, y1, x2, y2 } = arrowLineInBox(screen.width, screen.height)
              const headLen = Math.max(8, sw * 3.2)
              const head =
                ann.arrowHead === 'triangle' ? arrowHeadPoints(x1, y1, x2, y2, headLen) : null
              const lineEnd = head ? head.shaftEnd : { x: x2, y: y2 }
              return (
                <>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={lineEnd.x}
                    y2={lineEnd.y}
                    stroke={hex}
                    strokeWidth={sw}
                    strokeLinecap="butt"
                  />
                  {head && (
                    <polygon
                      points={`${head.tip.x},${head.tip.y} ${head.left.x},${head.left.y} ${head.right.x},${head.right.y}`}
                      fill={hex}
                    />
                  )}
                </>
              )
            })()}
          </svg>
        )}
        {type === 'ink' && ann.points.length > 1 && (
          <svg
            width={Math.max(1, screen.width)}
            height={Math.max(1, screen.height)}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            <polyline
              fill="none"
              stroke={hex}
              strokeWidth={Math.max(1.5, sw)}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={ann.points
                .map((p) => {
                  const s = pdfPointToScreen(p, pageH, zoom)
                  return `${s.x - screen.left},${s.y - screen.top}`
                })
                .join(' ')}
            />
          </svg>
        )}
        {flag && (
          <svg className="ann-flag-pin" viewBox="0 0 24 24" width="22" height="22" aria-hidden>
            <title>Fahne</title>
            <path d="M7 2.5v19" stroke={hex} strokeWidth="2.2" strokeLinecap="round" />
            <path d="M7 3.5h11.5L15.2 8.2 18.5 13H7z" fill={hex} />
          </svg>
        )}
        {(type === 'note' || type === 'textbox') && (!flag || showCallout) && (
          <div
            className={flag ? 'ann-flag-callout' : 'ann-note-body'}
            onPointerDown={editing ? (ev) => ev.stopPropagation() : undefined}
          >
            <AnnInlineText
              annId={ann.id}
              text={ann.text}
              placeholder={annPlaceholder(ann)}
              editing={editing}
              onChange={(text) => setAnnText(ann.id, text)}
              onDone={() => setEditingAnnId((cur) => (cur === ann.id ? null : cur))}
            />
          </div>
        )}
        {type === 'stamp' && <span className="ann-text">{stampDisplayLabel(ann)}</span>}
        {selected &&
          type !== 'ink' &&
          HANDLES.map((hnd) => (
            <div
              key={hnd}
              className={`handle ann-handle ${hnd}`}
              onPointerDown={(ev) => onPointerDownAnn(ev, ann, hnd)}
            />
          ))}
      </div>
    )
  }

  return (
    <>
    <div className="pages">
      {pages.map((i) => {
        const size = pageSizes[i] ?? { width: 595, height: 842 }
        const w = size.width * zoom
        const h = size.height * zoom
        return (
          <div
            key={i}
            className={`page-wrap${tool !== 'select' && tool !== 'fill' ? ' placing' : ''}`}
            ref={(el) => {
              pageRefs.current[i] = el
            }}
            style={{
              width: w,
              height: h,
              transform: viewRotation ? `rotate(${viewRotation}deg)` : undefined,
              transformOrigin: 'center center',
            }}
            onPointerDown={(e) => onPointerDownPage(e, i)}
          >
            <canvas
              ref={(el) => {
                canvasRefs.current[i] = el
              }}
              style={{ width: w, height: h }}
            />
            <div className="field-layer">
              {snapGuides?.pageIndex === i &&
                snapGuides.guides.map((g, gi) => {
                  if (g.orientation === 'v') {
                    const left = g.position * zoom
                    return (
                      <div
                        key={`sg-v-${gi}`}
                        className="snap-guide v"
                        style={{ left }}
                      />
                    )
                  }
                  const top = (size.height - g.position) * zoom
                  return (
                    <div key={`sg-h-${gi}`} className="snap-guide h" style={{ top }} />
                  )
                })}
              {searchHits.map((hit, hi) => {
                if (hit.pageIndex !== i || !hit.rect) return null
                const screen = pdfRectToScreen(hit.rect, size.height, zoom)
                const active = hi === activeSearchIndex
                return (
                  <div
                    key={`search-${hi}`}
                    ref={active ? activeHitRef : undefined}
                    className={`search-hit${active ? ' active' : ''}`}
                    title={hit.text}
                    style={{
                      left: screen.left,
                      top: screen.top,
                      width: Math.max(screen.width, 8),
                      height: Math.max(screen.height, 10),
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      onSelectSearchHit?.(hi)
                    }}
                  />
                )
              })}
              {annotations
                .filter((a) => a.pageIndex === i)
                .map((a) => renderAnn(a, size.height))}
              {fields
                .filter((f) => f.pageIndex === i)
                .map((f) => {
                  const screen = pdfRectToScreen(f.rect, size.height, zoom)
                  const selected = selectedIds.includes(f.id)
                  const textStyle = normalizeTextStyle(f)
                  // 1 PDF pt = 1 CSS px at zoom 1 (same space as the page canvas).
                  // Cap to the widget height so tall boxes (e.g. Adresse) don't look oversized.
                  const rawFontPx = Math.max(4, textStyle.fontSize * zoom)
                  const screenFontPx = Math.min(
                    rawFontPx,
                    Math.max(4, screen.height - 2),
                  )
                  const textCss: CSSProperties = {
                    fontSize: `${screenFontPx}px`,
                    fontFamily: cssFontFamily(textStyle.fontFamily),
                    fontWeight: cssFontWeight(textStyle.fontBold),
                    fontStyle: textStyle.fontItalic ? 'italic' : 'normal',
                    textDecoration: textStyle.fontUnderline ? 'underline' : undefined,
                    color: '#1d1d1f',
                    lineHeight: 1.15,
                  }
                  const choiceFill =
                    tool === 'fill' &&
                    !f.readOnly &&
                    (f.type === 'dropdown' || f.type === 'listbox')
                  const editing =
                    editingId === f.id ||
                    choiceFill ||
                    (tool === 'fill' && selected && f.type === 'text' && !f.readOnly)
                  const listboxRows = Math.max(
                    2,
                    Math.min(8, Math.floor(Math.max(18, screen.height) / Math.max(14, screenFontPx + 2))),
                  )
                  return (
                    <div
                      key={f.id}
                      className={`field-box${selected ? ' selected' : ''}${tool === 'fill' ? ' fillable' : ''}`}
                      data-type={f.type}
                      style={{
                        left: screen.left,
                        top: screen.top,
                        width: screen.width,
                        height: screen.height,
                      }}
                      title={
                        tool === 'fill' && f.type === 'button'
                          ? buttonFillTitle(f.buttonAction)
                          : undefined
                      }
                      onPointerDown={(e) => onPointerDownField(e, f)}
                      onContextMenu={(e) => openFieldMenu(e, f)}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        if (f.type === 'text' || f.type === 'dropdown' || f.type === 'listbox') {
                          onSelect([f.id])
                          setEditingId(f.id)
                        } else if (f.type === 'checkbox') {
                          commitFields(
                            fieldsRef.current.map((x) =>
                              x.id === f.id ? { ...x, checked: !x.checked } : x,
                            ),
                          )
                        } else if (f.type === 'radio') {
                          commitFields(
                            fieldsRef.current.map((x) =>
                              x.radioGroup === f.radioGroup
                                ? { ...x, checked: x.id === f.id }
                                : x,
                            ),
                          )
                        }
                      }}
                    >
                      {editing &&
                      (f.type === 'text' || f.type === 'dropdown' || f.type === 'listbox') ? (
                        f.type === 'dropdown' ? (
                          <select
                            className="field-input field-choice"
                            style={textCss}
                            value={f.value}
                            autoFocus={editingId === f.id && tool !== 'fill'}
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              onSelect([f.id])
                            }}
                            onClick={(e) => e.stopPropagation()}
                            onFocus={() => onSelect([f.id])}
                            onChange={(e) => {
                              commitFields(
                                fieldsRef.current.map((x) =>
                                  x.id === f.id ? { ...x, value: e.target.value } : x,
                                ),
                              )
                            }}
                            onBlur={() => {
                              if (tool !== 'fill') setEditingId(null)
                            }}
                          >
                            <option value="">—</option>
                            {f.options.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        ) : f.type === 'listbox' ? (
                          <select
                            className="field-input field-choice"
                            style={textCss}
                            size={Math.min(listboxRows, Math.max(2, f.options.length || 2))}
                            value={f.value}
                            autoFocus={editingId === f.id && tool !== 'fill'}
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              onSelect([f.id])
                            }}
                            onClick={(e) => e.stopPropagation()}
                            onFocus={() => onSelect([f.id])}
                            onChange={(e) => {
                              commitFields(
                                fieldsRef.current.map((x) =>
                                  x.id === f.id ? { ...x, value: e.target.value } : x,
                                ),
                              )
                            }}
                            onBlur={() => {
                              if (tool !== 'fill') setEditingId(null)
                            }}
                          >
                            <option value="">—</option>
                            {f.options.map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        ) : f.multiline ? (
                          <textarea
                            className="field-input"
                            style={textCss}
                            value={f.value}
                            autoFocus
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              commitFields(
                                fieldsRef.current.map((x) =>
                                  x.id === f.id ? { ...x, value: e.target.value } : x,
                                ),
                              )
                            }}
                            onBlur={() => setEditingId(null)}
                          />
                        ) : (
                          <input
                            className="field-input"
                            style={textCss}
                            value={f.value}
                            autoFocus
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              commitFields(
                                fieldsRef.current.map((x) =>
                                  x.id === f.id ? { ...x, value: e.target.value } : x,
                                ),
                              )
                            }}
                            onBlur={() => setEditingId(null)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') setEditingId(null)
                            }}
                          />
                        )
                      ) : f.type === 'checkbox' || f.type === 'radio' ? (
                        <span
                          className={`field-toggle${f.type === 'radio' ? ' radio' : ' check'}${
                            f.checked ? ' on' : ''
                          }`}
                          title={f.name}
                          aria-hidden
                        >
                          {f.checked && f.type === 'checkbox' ? (
                            <svg viewBox="0 0 16 16" className="field-toggle-mark" aria-hidden>
                              <path
                                d="M3.5 8.2 6.6 11.2 12.5 4.8"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          ) : null}
                          {f.checked && f.type === 'radio' ? (
                            <span className="field-toggle-dot" />
                          ) : null}
                        </span>
                      ) : (
                        (() => {
                          const fillValue =
                            f.type === 'button' ? f.buttonLabel || '' : f.value || ''
                          const isEmptyTextish =
                            (f.type === 'text' ||
                              f.type === 'dropdown' ||
                              f.type === 'listbox' ||
                              f.type === 'signature') &&
                            !fillValue
                          // Light name hint in the editor only — never written into the PDF / print.
                          const showHint = showFieldHints && isEmptyTextish
                          const label = showHint
                            ? f.name
                            : tool === 'fill'
                              ? fillValue
                              : f.type === 'button'
                                ? f.buttonLabel || f.name
                                : f.type === 'signature'
                                  ? f.value || f.name
                                  : f.value
                                    ? `${f.name}: ${f.value}`
                                    : f.name
                          return (
                            <span
                              className={`field-label${tool === 'fill' ? ' value-only' : ''}${
                                showHint ? ' hint' : ''
                              }`}
                              style={showHint ? { fontSize: screenFontPx } : textCss}
                            >
                              {label}
                            </span>
                          )
                        })()
                      )}
                      {selected &&
                        tool !== 'fill' &&
                        HANDLES.map((hnd) => (
                          <div
                            key={hnd}
                            className={`handle ${hnd}`}
                            onPointerDown={(e) => onPointerDownField(e, f, hnd)}
                          />
                        ))}
                    </div>
                  )
                })}
              {fieldSuggestions
                .map((s, idx) => ({ s, idx }))
                .filter(({ s }) => s.pageIndex === i)
                .map(({ s, idx }) => {
                  const scr = pdfRectToScreen(s.rect, size.height, zoom)
                  return (
                    <button
                      key={`sug-${idx}`}
                      type="button"
                      className="field-suggestion"
                      title="Vorschlag — Klick zum Entfernen"
                      style={{
                        left: scr.left,
                        top: scr.top,
                        width: scr.width,
                        height: scr.height,
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleSuggestion?.(idx)
                      }}
                    />
                  )
                })}
              {drawPreview && drawPreview.pageIndex === i && (
                <div
                  className="draw-rect"
                  style={{
                    left: drawPreview.left,
                    top: drawPreview.top,
                    width: drawPreview.width,
                    height: drawPreview.height,
                  }}
                />
              )}
              {inkPreview && inkPreview.pageIndex === i && inkPreview.points.length > 1 && (
                <svg
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: w,
                    height: h,
                    pointerEvents: 'none',
                  }}
                >
                  <polyline
                    fill="none"
                    stroke="#1971c2"
                    strokeWidth={2}
                    points={inkPreview.points.map((p) => `${p.x},${p.y}`).join(' ')}
                  />
                </svg>
              )}
            </div>
          </div>
        )
      })}
    </div>
    {ctxMenu && (
      <div
        className="ctx-menu"
        style={{ left: ctxMenu.x, top: ctxMenu.y }}
        onPointerDown={(e) => e.stopPropagation()}
        role="menu"
      >
        {ctxMenu.kind === 'field' && (
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCtxMenu(null)
                onShowFieldProps?.()
              }}
            >
              Eigenschaften
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCtxMenu(null)
                onCopySelected?.()
              }}
            >
              Kopieren
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCtxMenu(null)
                onDuplicateSelected?.()
              }}
            >
              Duplizieren
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCtxMenu(null)
                onPasteSelected?.()
              }}
            >
              Einfügen
            </button>
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => {
                setCtxMenu(null)
                onDeleteSelected?.()
              }}
            >
              Löschen
            </button>
          </>
        )}
        {ctxMenu.kind === 'ann' && (
          <>
            {ctxAnn && (ctxAnn.type === 'note' || ctxAnn.type === 'textbox') && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = ctxAnn.id
                  setCtxMenu(null)
                  onSelectAnnotation(id)
                  setEditingAnnId(id)
                }}
              >
                Text bearbeiten
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setCtxMenu(null)
                onShowAnnProps?.()
              }}
            >
              Eigenschaften
            </button>
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => {
                setCtxMenu(null)
                onDeleteSelected?.()
              }}
            >
              Löschen
            </button>
          </>
        )}
      </div>
    )}
    </>
  )
}