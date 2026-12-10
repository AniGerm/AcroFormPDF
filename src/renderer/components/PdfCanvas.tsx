import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import * as pdfjs from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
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
import { cssFontFamily, cssFontWeight, normalizeTextStyle } from '../lib/textStyle'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker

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
  onChangeFields: (fields: FormField[]) => void
  onChangeAnnotations: (annotations: Annotation[]) => void
  onPlaceFavorite?: FormField | null
  consumePlaceFavorite?: () => void
  onPageVisible?: (pageIndex: number) => void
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
  return tool as AnnotationType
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

function annVisualClass(type: AnnotationType): string {
  if (type === 'note') return ' note'
  if (type === 'textbox') return ' textbox'
  if (type === 'stamp') return ' stamp'
  return ''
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
}: Props) {
  const [pageCount, setPageCount] = useState(0)
  const [gridsVersion, setGridsVersion] = useState(0)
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
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null)
  const [snapGuides, setSnapGuides] = useState<{
    pageIndex: number
    guides: SnapGuide[]
  } | null>(null)
  const fieldsRef = useRef(fields)
  const annsRef = useRef(annotations)
  const selectedIdsRef = useRef(selectedIds)
  const editingIdRef = useRef(editingId)
  fieldsRef.current = fields
  annsRef.current = annotations
  selectedIdsRef.current = selectedIds
  editingIdRef.current = editingId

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

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i)
          if (cancelled) return
          const viewport = page.getViewport({ scale: zoom })
          let canvas = canvasRefs.current[i - 1]
          // One more frame if the page strip was still mounting.
          if (!canvas) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
            if (cancelled) return
            canvas = canvasRefs.current[i - 1]
          }
          if (!canvas) continue
          const ctx = canvas.getContext('2d')
          if (!ctx) continue
          canvas.width = viewport.width
          canvas.height = viewport.height
          // Own HTML overlays draw fields; skip pdf.js widget appearances
          // so saved values are not shown twice (canvas + overlay).
          await page.render({
            canvasContext: ctx,
            viewport,
            annotationMode: pdfjs.AnnotationMode.DISABLE,
          }).promise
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
  }, [data, zoom])

  useEffect(() => {
    if (!analyzeRequestId || !onFieldSuggestions) return
    // One suggestion pass per Analyse-click — never revive the banner on zoom/re-render.
    if (analyzeRequestId === lastAnalyzedRequestRef.current) return
    const grid = lineGridsRef.current[analyzePageIndex]
    if (!grid || (grid.xs.length < 2 && (grid.cellFills?.length ?? 0) < 1)) {
      // Grid still loading — gridsVersion bump will retry.
      return
    }
    let cancelled = false
    void (async () => {
      const existing = fieldsRef.current
        .filter((f) => f.pageIndex === analyzePageIndex)
        .map((f) => f.rect)
      let labeled: { x: number; y: number; width: number; height: number; text: string }[] = []
      try {
        const page = await pdfDocRef.current?.getPage(analyzePageIndex + 1)
        if (page) {
          const text = await page.getTextContent()
          labeled = text.items
            .map((item) => {
              if (!('str' in item) || !item.str?.trim()) return null
              const t = item.transform
              const x = Number(t[4])
              const y = Number(t[5])
              const fontHeight = Math.abs(Number(t[3]) || Number(t[0]) || 10)
              const width = Math.max(4, Number(item.width) || item.str.length * fontHeight * 0.5)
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
      lastAnalyzedRequestRef.current = analyzeRequestId
      const cells = suggestEmptyCells(grid, { existing, labeledTexts: labeled })
      onFieldSuggestions(cells.map((rect) => ({ pageIndex: analyzePageIndex, rect })))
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
    (next: FormField[]) => onChangeFields(next),
    [onChangeFields],
  )
  const commitAnns = useCallback(
    (next: Annotation[]) => onChangeAnnotations(next),
    [onChangeAnnotations],
  )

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
  ): Annotation => ({
    id: createAnnotationId(),
    type,
    pageIndex,
    rect: snap(rect, pageIndex).rect,
    color: defaultAnnColor(type),
    text,
    author: authorName,
    createdAt: new Date().toISOString(),
    points: [],
    strokeWidth: 2,
    stampKind: type === 'stamp' ? 'approved' : 'custom',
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
    e.preventDefault()
    onSelect([])
    onSelectAnnotation(ann.id)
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

    if (onPlaceFavorite && tool === 'select') {
      const pageH = pageSizes[pageIndex]?.height ?? 842
      const fav = onPlaceFavorite
      const small = fav.type === 'checkbox' || fav.type === 'radio'
      const width = small ? 16 : 140
      const height = small ? 16 : fav.multiline ? 48 : 22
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
        const primaryId = d.ids[0]
        const primaryOrigin = primaryId ? d.origin.get(primaryId) : null
        let moveDx = dx
        let moveDy = -dy
        let guides: SnapGuide[] = []
        if (d.kind === 'move' && primaryOrigin && primaryId) {
          const tentative = {
            ...primaryOrigin,
            x: primaryOrigin.x + dx,
            y: primaryOrigin.y - dy,
          }
          const aligned = snap(tentative, d.pageIndex, d.ids)
          moveDx = aligned.rect.x - primaryOrigin.x
          moveDy = aligned.rect.y - primaryOrigin.y
          guides = aligned.guides
        }
        setSnapGuides(guides.length ? { pageIndex: d.pageIndex, guides } : null)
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
            let { left, top, width: w, height: h } = screen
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
            const raw = screenRectToPdf({ left, top, width: w, height: h }, pageH, 1)
            return { ...f, rect: snap(raw, d.pageIndex, d.ids).rect }
          }),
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
        )
      }
    }

    const onUp = (e: PointerEvent) => {
      const d = drag.current
      if (!d) return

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
      } else if (d.kind === 'draw' && d.drawStart) {
        const pt = localPoint(d.pageIndex, e.clientX, e.clientY)
        const left = Math.min(d.drawStart.x, pt.x)
        const top = Math.min(d.drawStart.y, pt.y)
        let width = Math.abs(pt.x - d.drawStart.x)
        let height = Math.abs(pt.y - d.drawStart.y)

        if (FIELD_TOOLS.includes(tool)) {
          const small = tool === 'checkbox' || tool === 'radio'
          if (width < 8) width = (small ? 16 : 120) * zoom
          if (height < 8) height = (small ? 16 : tool === 'listbox' ? 64 : 22) * zoom
          const type = tool as FormField['type']
          const field = makeField(type, d.pageIndex, screenRectToPdf({ left, top, width, height }, pageH, zoom))
          commitFields([...fieldsRef.current, field])
          onSelect([field.id])
          onSelectAnnotation(null)
        } else if (ANN_TOOLS.includes(tool)) {
          if (width < 8) width = (tool === 'note' || tool === 'textbox' ? 140 : 80) * zoom
          if (height < 8) height = (tool === 'note' ? 48 : tool === 'textbox' ? 28 : 18) * zoom
          const type = annTypeFromTool(tool)
          let text = ''
          if (type === 'note') text = prompt('Notiztext:', 'Notiz') ?? 'Notiz'
          if (type === 'textbox') text = prompt('Text:', 'Text') ?? 'Text'
          const ann = makeAnnotation(type, d.pageIndex, screenRectToPdf({ left, top, width, height }, pageH, zoom), text)
          commitAnns([...annsRef.current, ann])
          onSelect([])
          onSelectAnnotation(ann.id)
        }
        setDrawPreview(null)
      } else if (d.kind === 'move' || d.kind === 'resize') {
        // Manual resize/move must keep the user size — never re-fit into a table cell.
        commitFields(
          fieldsRef.current.map((f) => {
            if (!d.ids.includes(f.id)) return f
            const placed = snap(f.rect, d.pageIndex, d.ids)
            return { ...f, rect: placed.rect }
          }),
        )
      } else if ((d.kind === 'move-ann' || d.kind === 'resize-ann') && d.annId) {
        commitAnns(
          annsRef.current.map((a) =>
            a.id === d.annId ? { ...a, rect: snap(a.rect, d.pageIndex).rect } : a,
          ),
        )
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

  const renderAnn = (a: Annotation, pageH: number) => {
    const screen = pdfRectToScreen(a.rect, pageH, zoom)
    const selected = selectedAnnotationId === a.id
    const type = a.type
    const style: CSSProperties = {
      left: screen.left,
      top: screen.top,
      width: screen.width,
      height: screen.height,
    }
    if (type === 'highlight') style.background = `${a.color}99`
    else if (type === 'note' || type === 'textbox') style.background = a.color || '#fff3bf'
    else if (type === 'redact') style.background = a.color
    else if (type === 'underline') {
      style.borderBottom = `2px solid ${a.color}`
      style.background = 'transparent'
    } else if (type === 'strike') {
      style.background = `linear-gradient(transparent 45%, ${a.color} 45%, ${a.color} 55%, transparent 55%)`
    } else if (type === 'rect' || type === 'ellipse' || type === 'arrow') {
      style.background = `${a.color}22`
      style.border = `${Math.max(2, a.strokeWidth)}px solid ${a.color}`
      style.boxShadow = `0 0 0 1px ${a.color}55`
      if (type === 'ellipse') style.borderRadius = '50%'
      if (type === 'arrow') style.color = a.color
    } else if (type === 'stamp') {
      style.background = `${a.color}22`
      style.border = `2px solid ${a.color}`
      style.color = a.color
      style.fontWeight = 700
      style.fontSize = 11
    } else if (type === 'ink') {
      style.background = 'transparent'
      style.border = selected ? '1px dashed rgba(0,0,0,0.25)' : 'none'
      style.overflow = 'visible'
    }

    const label =
      type === 'stamp'
        ? a.stampKind === 'approved'
          ? 'GENEHMIGT'
          : a.stampKind.toUpperCase()
        : a.text

    return (
      <div
        key={a.id}
        className={`ann-box${selected ? ' selected' : ''}${annVisualClass(type)}`}
        style={style}
        onPointerDown={(ev) => onPointerDownAnn(ev, a)}
        onContextMenu={(ev) => openAnnMenu(ev, a)}
        onDoubleClick={(ev) => {
          ev.stopPropagation()
          if (type === 'note' || type === 'textbox') {
            const t = prompt('Text:', a.text)
            if (t != null) {
              commitAnns(annsRef.current.map((x) => (x.id === a.id ? { ...x, text: t } : x)))
            }
          }
        }}
      >
        {type === 'ink' && a.points.length > 1 && (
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
              stroke={a.color}
              strokeWidth={Math.max(1.5, a.strokeWidth)}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={a.points
                .map((p) => {
                  const s = pdfPointToScreen(p, pageH, zoom)
                  return `${s.x - screen.left},${s.y - screen.top}`
                })
                .join(' ')}
            />
          </svg>
        )}
        {(type === 'note' || type === 'textbox' || type === 'stamp') && (
          <span className="ann-text">{label}</span>
        )}
        {type === 'arrow' && <span className="ann-text">→</span>}
        {selected &&
          type !== 'ink' &&
          HANDLES.map((hnd) => (
            <div
              key={hnd}
              className={`handle ${hnd}`}
              onPointerDown={(ev) => onPointerDownAnn(ev, a, hnd)}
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
            className="page-wrap"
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
                  const screenFontPx = Math.max(6, textStyle.fontSize * zoom)
                  const textCss: CSSProperties = {
                    fontSize: screenFontPx,
                    fontFamily: cssFontFamily(textStyle.fontFamily),
                    fontWeight: cssFontWeight(textStyle.fontBold),
                    fontStyle: textStyle.fontItalic ? 'italic' : 'normal',
                    textDecoration: textStyle.fontUnderline ? 'underline' : undefined,
                  }
                  const choiceFill =
                    tool === 'fill' &&
                    !f.readOnly &&
                    (f.type === 'dropdown' || f.type === 'listbox')
                  const editing =
                    editingId === f.id ||
                    choiceFill ||
                    (tool === 'fill' && selected && f.type === 'text' && !f.readOnly)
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
                            size={Math.min(4, Math.max(2, f.options.length || 2))}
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
                      ) : (
                        (() => {
                          const fillValue =
                            f.type === 'button'
                              ? f.buttonLabel || ''
                              : f.type === 'checkbox' || f.type === 'radio'
                                ? f.checked
                                  ? '☑'
                                  : '☐'
                                : f.value || ''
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
                                : f.type === 'checkbox' || f.type === 'radio'
                                  ? `${f.checked ? '☑' : '☐'} ${f.name}`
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