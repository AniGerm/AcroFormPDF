import { useCallback, useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { pdfRectToScreen, screenRectToPdf } from '../lib/coords'
import type { Annotation, FormField, PageSize, ToolMode } from '../../shared/types'
import {
  createAnnotationId,
  createFieldId,
  defaultFieldName,
  DEFAULT_FIELD,
} from '../../shared/types'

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
  onSelect: (ids: string[]) => void
  onSelectAnnotation: (id: string | null) => void
  onChangeFields: (fields: FormField[]) => void
  onChangeAnnotations: (annotations: Annotation[]) => void
  onPlaceFavorite?: FormField | null
  consumePlaceFavorite?: () => void
}

interface DragState {
  kind: 'move' | 'resize' | 'draw' | 'move-ann' | 'resize-ann'
  ids: string[]
  annId?: string
  handle?: Handle
  startX: number
  startY: number
  origin: Map<string, FormField['rect']>
  annOrigin?: Annotation['rect']
  pageIndex: number
  drawStart?: { x: number; y: number }
}

const FIELD_TOOLS: ToolMode[] = ['text', 'dropdown', 'checkbox', 'radio', 'signature']
const ANN_TOOLS: ToolMode[] = ['highlight', 'note']

export default function PdfCanvas({
  data,
  pageSizes,
  fields,
  annotations,
  selectedIds,
  selectedAnnotationId,
  tool,
  zoom,
  onSelect,
  onSelectAnnotation,
  onChangeFields,
  onChangeAnnotations,
  onPlaceFavorite,
  consumePlaceFavorite,
}: Props) {
  const [pageCount, setPageCount] = useState(0)
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([])
  const pageRefs = useRef<(HTMLDivElement | null)[]>([])
  const drag = useRef<DragState | null>(null)
  const [drawPreview, setDrawPreview] = useState<{
    pageIndex: number
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const fieldsRef = useRef(fields)
  const annsRef = useRef(annotations)
  fieldsRef.current = fields
  annsRef.current = annotations

  useEffect(() => {
    let cancelled = false
    const task = pdfjs.getDocument({ data: data.slice(0) }).promise

    void (async () => {
      const pdf = await task
      if (cancelled) return
      setPageCount(pdf.numPages)
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        if (cancelled) return
        const viewport = page.getViewport({ scale: zoom })
        const canvas = canvasRefs.current[i - 1]
        if (!canvas) continue
        const ctx = canvas.getContext('2d')
        if (!ctx) continue
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvasContext: ctx, viewport }).promise
      }
    })()

    return () => {
      cancelled = true
    }
  }, [data, zoom])

  const localPoint = (pageIndex: number, clientX: number, clientY: number) => {
    const el = pageRefs.current[pageIndex]
    if (!el) return { x: 0, y: 0 }
    const r = el.getBoundingClientRect()
    return { x: clientX - r.left, y: clientY - r.top }
  }

  const commitFields = useCallback(
    (next: FormField[]) => onChangeFields(next),
    [onChangeFields],
  )
  const commitAnns = useCallback(
    (next: Annotation[]) => onChangeAnnotations(next),
    [onChangeAnnotations],
  )

  const onPointerDownField = (
    e: React.PointerEvent,
    field: FormField,
    handle?: Handle,
  ) => {
    e.stopPropagation()
    e.preventDefault()
    onSelectAnnotation(null)

    if (tool === 'fill') {
      onSelect([field.id])
      if (field.type === 'checkbox') {
        commitFields(
          fieldsRef.current.map((x) =>
            x.id === field.id ? { ...x, checked: !x.checked } : x,
          ),
        )
      } else if (field.type === 'radio') {
        commitFields(
          fieldsRef.current.map((x) =>
            x.radioGroup === field.radioGroup
              ? { ...x, checked: x.id === field.id }
              : x,
          ),
        )
      } else if (field.type === 'text' || field.type === 'dropdown') {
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

  const onPointerDownAnn = (
    e: React.PointerEvent,
    ann: Annotation,
    handle?: Handle,
  ) => {
    e.stopPropagation()
    e.preventDefault()
    onSelect([])
    onSelectAnnotation(ann.id)
    drag.current = {
      kind: handle ? 'resize-ann' : 'move-ann',
      ids: [],
      annId: ann.id,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      origin: new Map(),
      annOrigin: { ...ann.rect },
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
      const width = fav.type === 'checkbox' || fav.type === 'radio' ? 16 : 140
      const height = fav.type === 'checkbox' || fav.type === 'radio' ? 16 : fav.multiline ? 48 : 22
      const rect = screenRectToPdf(
        { left: pt.x, top: pt.y, width: width * zoom, height: height * zoom },
        pageH,
        zoom,
      )
      const names = fieldsRef.current.map((f) => f.name)
      const name = names.includes(fav.name)
        ? defaultFieldName(fav.type, names)
        : fav.name
      const next: FormField = {
        ...DEFAULT_FIELD,
        ...fav,
        id: createFieldId(),
        name,
        pageIndex,
        rect,
        value: '',
        checked: false,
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

      if (d.kind === 'draw' && d.drawStart) {
        const pt = localPoint(d.pageIndex, e.clientX, e.clientY)
        const left = Math.min(d.drawStart.x, pt.x)
        const top = Math.min(d.drawStart.y, pt.y)
        setDrawPreview({
          pageIndex: d.pageIndex,
          left,
          top,
          width: Math.abs(pt.x - d.drawStart.x),
          height: Math.abs(pt.y - d.drawStart.y),
        })
        return
      }

      if (d.kind === 'move' || d.kind === 'resize') {
        const next = fieldsRef.current.map((f) => {
          if (!d.ids.includes(f.id)) return f
          const o = d.origin.get(f.id)
          if (!o) return f
          if (d.kind === 'move') {
            return { ...f, rect: { ...o, x: o.x + dx, y: o.y - dy } }
          }
          if (d.handle) {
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
            return {
              ...f,
              rect: screenRectToPdf({ left, top, width: w, height: h }, pageH, 1),
            }
          }
          return f
        })
        commitFields(next)
        return
      }

      if ((d.kind === 'move-ann' || d.kind === 'resize-ann') && d.annId && d.annOrigin) {
        const o = d.annOrigin
        let rect = o
        if (d.kind === 'move-ann') {
          rect = { ...o, x: o.x + dx, y: o.y - dy }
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
          annsRef.current.map((a) => (a.id === d.annId ? { ...a, rect } : a)),
        )
      }
    }

    const onUp = (e: PointerEvent) => {
      const d = drag.current
      if (!d) return
      if (d.kind === 'draw' && d.drawStart) {
        const pt = localPoint(d.pageIndex, e.clientX, e.clientY)
        const left = Math.min(d.drawStart.x, pt.x)
        const top = Math.min(d.drawStart.y, pt.y)
        let width = Math.abs(pt.x - d.drawStart.x)
        let height = Math.abs(pt.y - d.drawStart.y)
        const pageH = pageSizes[d.pageIndex]?.height ?? 842

        if (FIELD_TOOLS.includes(tool)) {
          if (width < 8) width = tool === 'checkbox' || tool === 'radio' ? 16 * zoom : 120 * zoom
          if (height < 8) height = tool === 'checkbox' || tool === 'radio' ? 16 * zoom : 22 * zoom
          const rect = screenRectToPdf({ left, top, width, height }, pageH, zoom)
          const type = tool as FormField['type']
          const names = fieldsRef.current.map((f) => f.name)
          const name = defaultFieldName(type, names)
          const field: FormField = {
            ...DEFAULT_FIELD,
            id: createFieldId(),
            name,
            type,
            pageIndex: d.pageIndex,
            rect,
            radioGroup: type === 'radio' ? 'Gruppe1' : '',
            exportValue: type === 'radio' ? name : type === 'checkbox' ? 'Yes' : '',
          }
          commitFields([...fieldsRef.current, field])
          onSelect([field.id])
          onSelectAnnotation(null)
        } else if (ANN_TOOLS.includes(tool)) {
          if (width < 8) width = tool === 'note' ? 140 * zoom : 80 * zoom
          if (height < 8) height = tool === 'note' ? 48 * zoom : 18 * zoom
          const rect = screenRectToPdf({ left, top, width, height }, pageH, zoom)
          const ann: Annotation = {
            id: createAnnotationId(),
            type: tool === 'note' ? 'note' : 'highlight',
            pageIndex: d.pageIndex,
            rect,
            color: tool === 'note' ? '#fff3bf' : '#ffe066',
            text: tool === 'note' ? 'Notiz' : '',
          }
          commitAnns([...annsRef.current, ann])
          onSelect([])
          onSelectAnnotation(ann.id)
        }
        setDrawPreview(null)
      }
      drag.current = null
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [
    commitAnns,
    commitFields,
    onSelect,
    onSelectAnnotation,
    pageSizes,
    tool,
    zoom,
  ])

  const pages = Array.from({ length: pageCount || pageSizes.length }, (_, i) => i)

  return (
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
            style={{ width: w, height: h }}
            onPointerDown={(e) => onPointerDownPage(e, i)}
          >
            <canvas
              ref={(el) => {
                canvasRefs.current[i] = el
              }}
              style={{ width: w, height: h }}
            />
            <div className="field-layer">
              {annotations
                .filter((a) => a.pageIndex === i)
                .map((a) => {
                  const screen = pdfRectToScreen(a.rect, size.height, zoom)
                  const selected = selectedAnnotationId === a.id
                  return (
                    <div
                      key={a.id}
                      className={`ann-box${selected ? ' selected' : ''}${a.type === 'note' ? ' note' : ''}`}
                      style={{
                        left: screen.left,
                        top: screen.top,
                        width: screen.width,
                        height: screen.height,
                        background:
                          a.type === 'highlight'
                            ? `${a.color}99`
                            : a.color || '#fff3bf',
                      }}
                      onPointerDown={(e) => onPointerDownAnn(e, a)}
                    >
                      {a.type === 'note' && (
                        <span className="ann-text">{a.text || 'Notiz'}</span>
                      )}
                      {selected &&
                        (['nw', 'ne', 'sw', 'se'] as Handle[]).map((hnd) => (
                          <div
                            key={hnd}
                            className={`handle ${hnd}`}
                            onPointerDown={(e) => onPointerDownAnn(e, a, hnd)}
                          />
                        ))}
                    </div>
                  )
                })}

              {fields
                .filter((f) => f.pageIndex === i)
                .map((f) => {
                  const screen = pdfRectToScreen(f.rect, size.height, zoom)
                  const selected = selectedIds.includes(f.id)
                  const editing = editingId === f.id || (tool === 'fill' && selected)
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
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        if (f.type === 'text' || f.type === 'dropdown') {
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
                      {editing && (f.type === 'text' || f.type === 'dropdown') ? (
                        f.type === 'dropdown' ? (
                          <select
                            className="field-input"
                            value={f.value}
                            autoFocus
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              commitFields(
                                fieldsRef.current.map((x) =>
                                  x.id === f.id ? { ...x, value: e.target.value } : x,
                                ),
                              )
                            }}
                            onBlur={() => setEditingId(null)}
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
                            value={f.value}
                            autoFocus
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
                            value={f.value}
                            autoFocus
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
                        <span className="field-label">
                          {f.type === 'checkbox' || f.type === 'radio'
                            ? `${f.checked ? '☑' : '☐'} ${f.name}`
                            : f.value
                              ? `${f.name}: ${f.value}`
                              : f.name}
                        </span>
                      )}
                      {selected &&
                        tool !== 'fill' &&
                        (['nw', 'ne', 'sw', 'se'] as Handle[]).map((hnd) => (
                          <div
                            key={hnd}
                            className={`handle ${hnd}`}
                            onPointerDown={(e) => onPointerDownField(e, f, hnd)}
                          />
                        ))}
                    </div>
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
            </div>
          </div>
        )
      })}
    </div>
  )
}
