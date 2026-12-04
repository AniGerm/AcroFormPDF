import type { PdfRect } from '../../shared/types'

export interface SnapGuide {
  /** Vertical line uses x; horizontal line uses y (PDF coords). */
  orientation: 'v' | 'h'
  position: number
}

export interface FieldSnapResult {
  rect: PdfRect
  guides: SnapGuide[]
  dx: number
  dy: number
}

type EdgeKind = 'left' | 'right' | 'midX' | 'bottom' | 'top' | 'midY'

function edges(rect: PdfRect): Record<EdgeKind, number> {
  return {
    left: rect.x,
    right: rect.x + rect.width,
    midX: rect.x + rect.width / 2,
    bottom: rect.y,
    top: rect.y + rect.height,
    midY: rect.y + rect.height / 2,
  }
}

const X_EDGES: EdgeKind[] = ['left', 'right', 'midX']
const Y_EDGES: EdgeKind[] = ['bottom', 'top', 'midY']

/**
 * Snap a rect to edges/centers of other rects on the same page.
 * Returns adjusted rect, guide lines, and the applied delta.
 */
export function snapRectToFields(
  rect: PdfRect,
  others: PdfRect[],
  tolerance = 4,
): FieldSnapResult {
  if (!others.length || tolerance <= 0) {
    return { rect, guides: [], dx: 0, dy: 0 }
  }

  const self = edges(rect)
  let bestDx: { delta: number; guide: number } | null = null
  let bestDy: { delta: number; guide: number } | null = null

  for (const other of others) {
    const o = edges(other)
    for (const a of X_EDGES) {
      for (const b of X_EDGES) {
        const delta = o[b] - self[a]
        if (Math.abs(delta) > tolerance) continue
        if (!bestDx || Math.abs(delta) < Math.abs(bestDx.delta)) {
          bestDx = { delta, guide: o[b] }
        }
      }
    }
    for (const a of Y_EDGES) {
      for (const b of Y_EDGES) {
        const delta = o[b] - self[a]
        if (Math.abs(delta) > tolerance) continue
        if (!bestDy || Math.abs(delta) < Math.abs(bestDy.delta)) {
          bestDy = { delta, guide: o[b] }
        }
      }
    }
  }

  const dx = bestDx?.delta ?? 0
  const dy = bestDy?.delta ?? 0
  const guides: SnapGuide[] = []
  if (bestDx) guides.push({ orientation: 'v', position: bestDx.guide })
  if (bestDy) guides.push({ orientation: 'h', position: bestDy.guide })

  return {
    rect: { ...rect, x: rect.x + dx, y: rect.y + dy },
    guides,
    dx,
    dy,
  }
}

/** Apply field-edge snap then optional grid snap. */
export function snapFieldPlacement(
  rect: PdfRect,
  others: PdfRect[],
  opts: {
    enabled: boolean
    tolerance?: number
    gridSize: number
    gridEnabled: boolean
    snapRect: (r: PdfRect, grid: number, enabled: boolean) => PdfRect
  },
): FieldSnapResult {
  if (!opts.enabled) {
    const gridded = opts.snapRect(rect, opts.gridSize, opts.gridEnabled)
    return { rect: gridded, guides: [], dx: gridded.x - rect.x, dy: gridded.y - rect.y }
  }
  const aligned = snapRectToFields(rect, others, opts.tolerance ?? 4)
  const gridded = opts.snapRect(aligned.rect, opts.gridSize, opts.gridEnabled && !aligned.guides.length)
  return {
    rect: gridded,
    guides: aligned.guides,
    dx: gridded.x - rect.x,
    dy: gridded.y - rect.y,
  }
}
