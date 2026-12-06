import type { PdfRect } from '../../shared/types'

export interface PageLineGrid {
  /** Sorted unique X positions of vertical lines (PDF user space). */
  xs: number[]
  /** Sorted unique Y positions of horizontal lines (PDF user space). */
  ys: number[]
}

const IDENTITY: number[] = [1, 0, 0, 1, 0, 0]

function multiply(a: number[], b: number[]): number[] {
  return [
    a[0]! * b[0]! + a[2]! * b[1]!,
    a[1]! * b[0]! + a[3]! * b[1]!,
    a[0]! * b[2]! + a[2]! * b[3]!,
    a[1]! * b[2]! + a[3]! * b[3]!,
    a[0]! * b[4]! + a[2]! * b[5]! + a[4]!,
    a[1]! * b[4]! + a[3]! * b[5]! + a[5]!,
  ]
}

function apply(m: number[], x: number, y: number): [number, number] {
  return [m[0]! * x + m[2]! * y + m[4]!, m[1]! * x + m[3]! * y + m[5]!]
}

function transformRect(m: number[], x: number, y: number, w: number, h: number): PdfRect {
  const p1 = apply(m, x, y)
  const p2 = apply(m, x + w, y)
  const p3 = apply(m, x, y + h)
  const p4 = apply(m, x + w, y + h)
  const xs = [p1[0], p2[0], p3[0], p4[0]]
  const ys = [p1[1], p2[1], p3[1], p4[1]]
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

function pushUnique(sorted: number[], value: number, tol: number): void {
  for (let i = 0; i < sorted.length; i++) {
    if (Math.abs(sorted[i]! - value) <= tol) {
      sorted[i] = (sorted[i]! + value) / 2
      return
    }
  }
  sorted.push(value)
  sorted.sort((a, b) => a - b)
}

export interface PdfjsOpsLike {
  save: number
  restore: number
  transform: number
  constructPath: number
  rectangle?: number
  moveTo?: number
  lineTo?: number
}

/**
 * Collect horizontal/vertical ruling lines from a pdf.js operator list.
 * Thin filled rectangles (common in Word/LibreOffice tables) count as lines.
 */
export function extractLineGrid(
  fnArray: number[],
  argsArray: unknown[],
  OPS: PdfjsOpsLike,
  pageSize: { width: number; height: number },
  opts?: { lineTol?: number; mergeTol?: number },
): PageLineGrid {
  const lineTol = opts?.lineTol ?? 1.75
  const mergeTol = opts?.mergeTol ?? 1.25
  const xs: number[] = []
  const ys: number[] = []
  const stack: number[][] = []
  let ctm = IDENTITY.slice()

  const addV = (x: number) => {
    if (x < -2 || x > pageSize.width + 2) return
    pushUnique(xs, x, mergeTol)
  }
  const addH = (y: number) => {
    if (y < -2 || y > pageSize.height + 2) return
    pushUnique(ys, y, mergeTol)
  }

  const absorbRect = (r: PdfRect) => {
    // Skip page-sized boxes (backgrounds).
    if (r.width > pageSize.width * 0.92 && r.height > pageSize.height * 0.92) return
    if (r.width < 0.05 || r.height < 0.05) return

    const thinH = r.height <= lineTol && r.width >= 8
    const thinV = r.width <= lineTol && r.height >= 8
    if (thinH) {
      addH(r.y + r.height / 2)
      return
    }
    if (thinV) {
      addV(r.x + r.width / 2)
      return
    }
    // Box edges as candidate cell borders (tables drawn as closed rects).
    if (r.width >= 10 && r.height >= 8 && r.width < pageSize.width * 0.95) {
      addV(r.x)
      addV(r.x + r.width)
      addH(r.y)
      addH(r.y + r.height)
    }
  }

  const RECT = OPS.rectangle ?? 19
  const MOVE = OPS.moveTo ?? 13
  const LINE = OPS.lineTo ?? 14

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i]!
    const args = argsArray[i]
    if (fn === OPS.save) {
      stack.push(ctm.slice())
      continue
    }
    if (fn === OPS.restore) {
      ctm = stack.pop() ?? IDENTITY.slice()
      continue
    }
    if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
      ctm = multiply(ctm, (args as number[]).map(Number))
      continue
    }
    if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
      const subOps = args[0] as number[]
      const coords = args[1] as number[]
      if (!Array.isArray(subOps) || !Array.isArray(coords)) continue
      let ci = 0
      let penX = 0
      let penY = 0
      for (const op of subOps) {
        if (op === RECT && ci + 4 <= coords.length) {
          const x = Number(coords[ci]!)
          const y = Number(coords[ci + 1]!)
          const w = Number(coords[ci + 2]!)
          const h = Number(coords[ci + 3]!)
          ci += 4
          absorbRect(transformRect(ctm, x, y, w, h))
        } else if (op === MOVE && ci + 2 <= coords.length) {
          const p = apply(ctm, Number(coords[ci]!), Number(coords[ci + 1]!))
          penX = p[0]
          penY = p[1]
          ci += 2
        } else if (op === LINE && ci + 2 <= coords.length) {
          const p = apply(ctm, Number(coords[ci]!), Number(coords[ci + 1]!))
          const x2 = p[0]
          const y2 = p[1]
          ci += 2
          const dx = Math.abs(x2 - penX)
          const dy = Math.abs(y2 - penY)
          if (dy <= lineTol && dx >= 8) addH((penY + y2) / 2)
          else if (dx <= lineTol && dy >= 8) addV((penX + x2) / 2)
          penX = x2
          penY = y2
        } else {
          // Unknown sub-op — bail on this constructPath chunk.
          break
        }
      }
      continue
    }
  }

  return { xs, ys }
}

/**
 * Fit `rect` into the table cell under its center, with a small inset.
 * Returns null if no enclosing cell is found.
 */
export function fitRectToCell(
  rect: PdfRect,
  grid: PageLineGrid,
  inset = 1.5,
): PdfRect | null {
  if (grid.xs.length < 2 || grid.ys.length < 2) return null
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2

  let left = -Infinity
  let right = Infinity
  for (const x of grid.xs) {
    if (x <= cx && x > left) left = x
    if (x >= cx && x < right) right = x
  }
  let bottom = -Infinity
  let top = Infinity
  for (const y of grid.ys) {
    if (y <= cy && y > bottom) bottom = y
    if (y >= cy && y < top) top = y
  }

  if (!Number.isFinite(left) || !Number.isFinite(right) || right - left < 6) return null
  if (!Number.isFinite(bottom) || !Number.isFinite(top) || top - bottom < 6) return null
  // Reject huge "cells" (page gutters).
  if (right - left > 420 || top - bottom > 120) return null

  const pad = Math.max(0, inset)
  const x = left + pad
  const y = bottom + pad
  const width = Math.max(4, right - left - pad * 2)
  const height = Math.max(4, top - bottom - pad * 2)
  return { x, y, width, height }
}
