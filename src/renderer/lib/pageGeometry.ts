import type { PdfRect } from '../../shared/types'

export interface PageLineGrid {
  /** Sorted unique X positions of vertical lines (PDF user space). */
  xs: number[]
  /** Sorted unique Y positions of horizontal lines (PDF user space). */
  ys: number[]
  /**
   * Compact filled rectangles that look like table/input cells
   * (zebra rows, cell backgrounds). Best source for auto-suggest.
   */
  cellFills: PdfRect[]
  /**
   * Horizontal underline / rule segments with real width (PDF user space).
   * Used for blank-line forms (e.g. Schengen) where input sits above the stroke.
   */
  underlines?: PdfRect[]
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

/** Merge nearby line positions (double/triple table rules) into midpoints. */
export function clusterPositions(sorted: number[], tol = 3.25): number[] {
  if (sorted.length === 0) return []
  const out: number[] = []
  let group: number[] = [sorted[0]!]
  for (let i = 1; i < sorted.length; i++) {
    const v = sorted[i]!
    if (v - group[group.length - 1]! <= tol) {
      group.push(v)
    } else {
      out.push(group.reduce((a, b) => a + b, 0) / group.length)
      group = [v]
    }
  }
  out.push(group.reduce((a, b) => a + b, 0) / group.length)
  return out
}

function rectArea(r: PdfRect): number {
  return Math.max(0, r.width) * Math.max(0, r.height)
}

function rectsOverlap(a: PdfRect, b: PdfRect, pad = 0): boolean {
  return !(
    a.x + a.width + pad <= b.x ||
    b.x + b.width + pad <= a.x ||
    a.y + a.height + pad <= b.y ||
    b.y + b.height + pad <= a.y
  )
}

function containsPoint(r: PdfRect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height
}

function insetRect(r: PdfRect, inset: number): PdfRect {
  const pad = Math.max(0, inset)
  return {
    x: r.x + pad,
    y: r.y + pad,
    width: Math.max(4, r.width - pad * 2),
    height: Math.max(4, r.height - pad * 2),
  }
}

interface ShortStrokeSeg {
  /** Constant y for horizontal strokes. */
  y?: number
  x1?: number
  x2?: number
  /** Constant x for vertical strokes. */
  x?: number
  y1?: number
  y2?: number
}

/**
 * Word/LibreOffice sometimes strokes each checkbox edge in its own 2-point path
 * instead of one closed 4–5 point polyline. Pair short horizontals + verticals.
 */
export function checkboxesFromShortStrokes(
  horiz: ShortStrokeSeg[],
  vert: ShortStrokeSeg[],
  tol = 2.5,
): PdfRect[] {
  const rects: PdfRect[] = []
  const segKey = (r: PdfRect) =>
    `${Math.round(r.x * 2)}:${Math.round(r.y * 2)}:${Math.round(r.width * 2)}:${Math.round(r.height * 2)}`
  const seen = new Set<string>()

  const vertSpans = (x: number, yLo: number, yHi: number) =>
    vert.some(
      (v) =>
        v.x != null &&
        Math.abs(v.x - x) <= tol &&
        v.y1 != null &&
        v.y2 != null &&
        v.y1 <= yLo + tol &&
        v.y2 >= yHi - tol,
    )

  for (let i = 0; i < horiz.length; i++) {
    for (let j = i + 1; j < horiz.length; j++) {
      const h1 = horiz[i]!
      const h2 = horiz[j]!
      if (h1.y == null || h2.y == null || h1.x1 == null || h1.x2 == null || h2.x1 == null || h2.x2 == null)
        continue
      const yLo = Math.min(h1.y, h2.y)
      const yHi = Math.max(h1.y, h2.y)
      const height = yHi - yLo
      if (height < 10 || height > 20) continue
      const xLeft = Math.max(h1.x1, h2.x1)
      const xRight = Math.min(h1.x2, h2.x2)
      const width = xRight - xLeft
      if (width < 10 || width > 20) continue
      const aspect = width / Math.max(0.1, height)
      if (aspect < 0.65 || aspect > 1.5) continue

      const vertSupport = vertSpans(xLeft, yLo, yHi) || vertSpans(xRight, yLo, yHi)
      if (!vertSupport) continue

      const r: PdfRect = { x: xLeft, y: yLo, width, height }
      if (r.y <= 8 && r.x <= 8) continue
      const key = segKey(r)
      if (seen.has(key)) continue
      seen.add(key)
      rects.push(r)
    }
  }
  return rects
}

/**
 * Prefer the smaller (inner) fill when zebra + border boxes overlap.
 */
export function dedupeCellFills(fills: PdfRect[]): PdfRect[] {
  const sorted = [...fills].sort((a, b) => rectArea(a) - rectArea(b))
  const kept: PdfRect[] = []
  for (const f of sorted) {
    const cx = f.x + f.width / 2
    const cy = f.y + f.height / 2
    if (kept.some((k) => containsPoint(k, cx, cy) || rectsOverlap(k, f))) continue
    kept.push(f)
  }
  return kept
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
 * Collect horizontal/vertical ruling lines and cell-like fills from a pdf.js operator list.
 * Only thin strokes/rects count as table rules (not filled cell boxes).
 */
export function extractLineGrid(
  fnArray: number[],
  argsArray: unknown[],
  OPS: PdfjsOpsLike,
  pageSize: { width: number; height: number },
  opts?: { lineTol?: number; mergeTol?: number; clusterTol?: number },
): PageLineGrid {
  const lineTol = opts?.lineTol ?? 1.75
  const mergeTol = opts?.mergeTol ?? 1.25
  const clusterTol = opts?.clusterTol ?? 5.5
  const xs: number[] = []
  const ys: number[] = []
  const cellFills: PdfRect[] = []
  const underlines: PdfRect[] = []
  const shortHoriz: ShortStrokeSeg[] = []
  const shortVert: ShortStrokeSeg[] = []
  const stack: number[][] = []
  let ctm = IDENTITY.slice()

  const recordShortStroke = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.abs(x2 - x1)
    const dy = Math.abs(y2 - y1)
    if (dx <= lineTol && dy >= 7 && dy <= 20) {
      shortVert.push({ x: (x1 + x2) / 2, y1: Math.min(y1, y2), y2: Math.max(y1, y2) })
    } else if (dy <= lineTol && dx >= 7 && dx <= 20) {
      shortHoriz.push({ y: (y1 + y2) / 2, x1: Math.min(x1, x2), x2: Math.max(x1, x2) })
    }
  }

  const addV = (x: number) => {
    if (x < -2 || x > pageSize.width + 2) return
    pushUnique(xs, x, mergeTol)
  }
  const addH = (y: number) => {
    if (y < -2 || y > pageSize.height + 2) return
    pushUnique(ys, y, mergeTol)
  }
  const addUnderline = (r: PdfRect) => {
    if (r.width < 24) return
    underlines.push({
      x: r.x,
      y: r.y + r.height / 2,
      width: r.width,
      height: Math.max(r.height, 0.5),
    })
  }

  const absorbRect = (r: PdfRect) => {
    if (r.width > pageSize.width * 0.92 && r.height > pageSize.height * 0.92) return
    if (r.width < 0.05 || r.height < 0.05) return

    // Thin filled rects = Word/LibreOffice table rules.
    const thinH = r.height <= lineTol && r.width >= 12
    const thinV = r.width <= lineTol && r.height >= 12
    if (thinH) {
      addH(r.y + r.height / 2)
      // Endpoints of horizontal rules often mark column boundaries.
      addV(r.x)
      addV(r.x + r.width)
      addUnderline(r)
      return
    }
    if (thinV) {
      addV(r.x + r.width / 2)
      addH(r.y)
      addH(r.y + r.height)
      return
    }
    // Compact row/cell fills: edges + candidate for auto-suggest / snap.
    const nearSquareCheckbox =
      r.width >= 7 &&
      r.width <= 18 &&
      r.height >= 7 &&
      r.height <= 18 &&
      r.width / Math.max(0.1, r.height) >= 0.7 &&
      r.width / Math.max(0.1, r.height) <= 1.4 &&
      r.y > 8
    if (
      nearSquareCheckbox ||
      (r.height >= 8 &&
        r.height <= 40 &&
        r.width >= 20 &&
        r.width < pageSize.width * 0.9)
    ) {
      addV(r.x)
      addV(r.x + r.width)
      addH(r.y)
      addH(r.y + r.height)
      cellFills.push(r)
    }
  }

  /** Stroked checkbox squares (Word often draws 4–5 point polylines, not fill rects). */
  const absorbCheckboxPoly = (pts: [number, number][]) => {
    if (pts.length < 4 || pts.length > 5) return
    const pxs = pts.map((p) => p[0])
    const pys = pts.map((p) => p[1])
    const w = Math.max(...pxs) - Math.min(...pxs)
    const h = Math.max(...pys) - Math.min(...pys)
    if (w < 7 || w > 18 || h < 7 || h > 18) return
    const aspect = w / Math.max(0.1, h)
    if (aspect < 0.7 || aspect > 1.4) return
    const r: PdfRect = {
      x: Math.min(...pxs),
      y: Math.min(...pys),
      width: w,
      height: h,
    }
    // Ignore page-corner noise.
    if (r.y <= 8 && r.x <= 8) return
    absorbRect(r)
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
      const polyPts: [number, number][] = []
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
          polyPts.push([penX, penY])
          ci += 2
        } else if (op === LINE && ci + 2 <= coords.length) {
          const p = apply(ctm, Number(coords[ci]!), Number(coords[ci + 1]!))
          const x2 = p[0]
          const y2 = p[1]
          ci += 2
          polyPts.push([x2, y2])
          const dx = Math.abs(x2 - penX)
          const dy = Math.abs(y2 - penY)
          if (dy <= lineTol && dx >= 12) {
            const yMid = (penY + y2) / 2
            addH(yMid)
            addUnderline({
              x: Math.min(penX, x2),
              y: yMid,
              width: dx,
              height: Math.max(dy, 0.5),
            })
          } else if (dx <= lineTol && dy >= 12) addV((penX + x2) / 2)
          penX = x2
          penY = y2
        } else {
          break
        }
      }
      if (polyPts.length === 2) {
        recordShortStroke(polyPts[0]![0], polyPts[0]![1], polyPts[1]![0], polyPts[1]![1])
      }
      absorbCheckboxPoly(polyPts)
    }
  }

  for (const r of checkboxesFromShortStrokes(shortHoriz, shortVert)) {
    absorbRect(r)
  }

  return {
    xs: clusterPositions(xs, clusterTol),
    ys: clusterPositions(ys, clusterTol),
    cellFills: dedupeCellFills(cellFills),
    underlines,
  }
}

export interface FitCellOptions {
  inset?: number
  /** Reject cells larger than this (pt). */
  maxCellWidth?: number
  maxCellHeight?: number
  /**
   * If the drawn rect is already intentional (not a tiny click), only accept a
   * cell fit when the result stays within this factor of the drawn size.
   */
  maxSizeRatio?: number
}

function fitFromFills(rect: PdfRect, fills: PdfRect[], inset: number): PdfRect | null {
  if (!fills.length) return null
  const cx = rect.x + Math.max(rect.width, 1) / 2
  const cy = rect.y + Math.max(rect.height, 1) / 2
  let best: PdfRect | null = null
  let bestArea = Infinity
  for (const f of fills) {
    if (!containsPoint(f, cx, cy)) continue
    const area = rectArea(f)
    if (area < bestArea) {
      bestArea = area
      best = f
    }
  }
  if (!best) return null
  // Printed checkbox squares must keep the exact outline size.
  if (isCheckboxMark(best)) return best
  return insetRect(best, inset)
}

function fitFromLines(
  rect: PdfRect,
  grid: PageLineGrid,
  opts: FitCellOptions,
): PdfRect | null {
  const inset = opts.inset ?? 1.5
  const maxCellWidth = opts.maxCellWidth ?? 280
  const maxCellHeight = opts.maxCellHeight ?? 48
  const maxSizeRatio = opts.maxSizeRatio ?? 2.2

  if (grid.xs.length < 2 || grid.ys.length < 2) return null
  const cx = rect.x + Math.max(rect.width, 1) / 2
  const cy = rect.y + Math.max(rect.height, 1) / 2

  let left = -Infinity
  let right = Infinity
  for (const x of grid.xs) {
    if (x <= cx + 0.5 && x > left) left = x
    if (x >= cx - 0.5 && x < right) right = x
  }
  let bottom = -Infinity
  let top = Infinity
  for (const y of grid.ys) {
    if (y <= cy + 0.5 && y > bottom) bottom = y
    if (y >= cy - 0.5 && y < top) top = y
  }

  if (!Number.isFinite(left) || !Number.isFinite(right) || right - left < 8) return null
  if (!Number.isFinite(bottom) || !Number.isFinite(top) || top - bottom < 6) return null
  if (right - left > maxCellWidth || top - bottom > maxCellHeight) return null

  const cell = { x: left, y: bottom, width: right - left, height: top - bottom }
  const fitted = isCheckboxMark(cell) ? cell : insetRect(cell, inset)

  const drawnTiny = rect.width < 36 || rect.height < 12
  if (!drawnTiny) {
    if (fitted.width > rect.width * maxSizeRatio || fitted.height > rect.height * maxSizeRatio)
      return null
    if (fitted.width < rect.width / maxSizeRatio || fitted.height < rect.height / maxSizeRatio)
      return null
  }

  return fitted
}

/**
 * Fit `rect` into the table cell under its center, with a small inset.
 * Prefers filled cell backgrounds, then ruling-line grid.
 */
export function fitRectToCell(
  rect: PdfRect,
  grid: PageLineGrid,
  insetOrOpts: number | FitCellOptions = 1.5,
): PdfRect | null {
  const opts: FitCellOptions =
    typeof insetOrOpts === 'number' ? { inset: insetOrOpts } : insetOrOpts
  const inset = opts.inset ?? 1.5
  const maxCellWidth = opts.maxCellWidth ?? 280
  const maxCellHeight = opts.maxCellHeight ?? 48
  const maxSizeRatio = opts.maxSizeRatio ?? 2.2

  const fromFill = fitFromFills(rect, grid.cellFills ?? [], inset)
  if (fromFill) {
    if (fromFill.width > maxCellWidth || fromFill.height > maxCellHeight) {
      // fall through to lines
    } else {
      const drawnTiny = rect.width < 36 || rect.height < 12
      if (
        drawnTiny ||
        (fromFill.width <= rect.width * maxSizeRatio &&
          fromFill.height <= rect.height * maxSizeRatio &&
          fromFill.width >= rect.width / maxSizeRatio &&
          fromFill.height >= rect.height / maxSizeRatio)
      ) {
        return fromFill
      }
    }
  }

  return fitFromLines(rect, grid, opts)
}

export interface LabeledText {
  x: number
  y: number
  width: number
  height: number
  text: string
}

export interface SuggestCellsOptions {
  inset?: number
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  /** Skip candidates whose center lies inside an existing field. */
  existing?: PdfRect[]
  /**
   * PDF text runs — cells that already contain visible labels (headers,
   * column titles) are skipped so Analyse doesn't drop fields on them.
   */
  labeledTexts?: LabeledText[]
}

/** True when the cell looks like a label/header rather than an empty input. */
export function cellLooksLabeled(cell: PdfRect, texts: LabeledText[]): boolean {
  if (!texts.length) return false
  let covered = 0
  let letters = 0
  for (const t of texts) {
    const cx = t.x + t.width / 2
    const cy = t.y + t.height / 2
    if (!containsPoint(cell, cx, cy) && !rectsOverlap(cell, t, -1)) continue
    const txt = t.text.replace(/\s+/g, '')
    if (txt.length < 1) continue
    letters += txt.length
    covered += Math.min(rectArea(t), rectArea(cell))
  }
  if (letters >= 2) return true
  if (covered >= rectArea(cell) * 0.18) return true
  return false
}

/**
 * Turn horizontal underline strokes into input rects sitting just above the line.
 * Typical for Schengen-style blanks: write above the rule, "(Name)" below.
 */
export function suggestFromUnderlines(
  underlines: PdfRect[],
  opts: {
    insetX?: number
    fieldHeight?: number
    minWidth?: number
    maxWidth?: number
    pageHeight?: number
    existing?: PdfRect[]
    labeledTexts?: LabeledText[]
  } = {},
): PdfRect[] {
  const insetX = opts.insetX ?? 1
  const fieldHeight = opts.fieldHeight ?? 14
  const minWidth = opts.minWidth ?? 40
  const maxWidth = opts.maxWidth ?? 520
  const pageHeight = opts.pageHeight ?? 900
  const existing = opts.existing ?? []
  const labeledTexts = opts.labeledTexts ?? []

  const isFree = (r: PdfRect) => {
    const cx = r.x + r.width / 2
    const cy = r.y + r.height / 2
    return !existing.some((e) => containsPoint(e, cx, cy) || rectsOverlap(e, r, -2))
  }

  // Dedupe thin-rect + stroke duplicates of the same blank.
  const sorted = [...underlines].sort((a, b) => b.y - a.y || a.x - b.x || b.width - a.width)
  const kept: PdfRect[] = []
  for (const u of sorted) {
    if (
      kept.some(
        (k) =>
          Math.abs(k.y - u.y) <= 2.5 &&
          Math.abs(k.x - u.x) <= 4 &&
          Math.abs(k.width - u.width) <= 8,
      )
    ) {
      continue
    }
    kept.push(u)
  }

  const out: PdfRect[] = []
  for (const u of kept) {
    if (u.width < minWidth || u.width > maxWidth) continue
    // Decorative page rules (header/footer bars spanning almost full width).
    if (u.width > maxWidth * 0.92 && (u.y > pageHeight - 40 || u.y < 40)) continue

    const rect: PdfRect = {
      x: u.x + insetX,
      // PDF y grows upward — field sits on top of the underline.
      y: u.y + 0.75,
      width: Math.max(8, u.width - insetX * 2),
      height: fieldHeight,
    }
    // Only reject when text already sits in the blank (above the line), not
    // for "(Name)" captions that live below the stroke.
    if (cellLooksLabeled(rect, labeledTexts)) continue
    if (!isFree(rect)) continue
    out.push(rect)
  }
  return out
}

/** Printed checkbox outline (~square, ~8–18 pt). */
export function isCheckboxMark(r: PdfRect): boolean {
  if (r.width < 7 || r.width > 18 || r.height < 7 || r.height > 18) return false
  const aspect = r.width / Math.max(0.1, r.height)
  return aspect >= 0.7 && aspect <= 1.4
}

/**
 * Propose empty input cells for form-field auto-placement.
 * Prefers table cell fills; merges checkbox squares; then underline blanks;
 * then line-grid rectangles.
 */
export function suggestEmptyCells(
  grid: PageLineGrid,
  opts: SuggestCellsOptions = {},
): PdfRect[] {
  const inset = opts.inset ?? 1.25
  const minWidth = opts.minWidth ?? 22
  const maxWidth = opts.maxWidth ?? 320
  const minHeight = opts.minHeight ?? 10
  const maxHeight = opts.maxHeight ?? 36
  const existing = opts.existing ?? []
  const labeledTexts = opts.labeledTexts ?? []

  const isFree = (r: PdfRect) => {
    const cx = r.x + r.width / 2
    const cy = r.y + r.height / 2
    return !existing.some((e) => containsPoint(e, cx, cy) || rectsOverlap(e, r, -2))
  }

  const sizeOk = (r: PdfRect) =>
    r.width >= minWidth &&
    r.width <= maxWidth &&
    r.height >= minHeight &&
    r.height <= maxHeight

  const fills = grid.cellFills ?? []
  const checkboxFills = fills
    .filter(isCheckboxMark)
    .filter((f) => !cellLooksLabeled(f, labeledTexts))
    .filter(isFree)

  const fromFills = fills
    .filter((f) => !isCheckboxMark(f))
    .filter(sizeOk)
    .filter((f) => {
      // Skip likely header rows: many wide-ish tall cells on one band.
      if (f.height <= 22) return true
      const siblings = fills.filter(
        (o) => Math.abs(o.y - f.y) < 4 && Math.abs(o.height - f.height) < 4,
      )
      return siblings.length < 6
    })
    .filter((f) => !cellLooksLabeled(f, labeledTexts))
    .map((f) => insetRect(f, inset))
    .filter(isFree)

  let main: PdfRect[] = []
  // Table forms: cell backgrounds are the most reliable source.
  if (fromFills.length >= 3) {
    main = fromFills
  } else {
    // Underline blanks (Schengen-style): write above the black rule.
    const underlines = grid.underlines ?? []
    if (underlines.length >= 3) {
      const fromUnder = suggestFromUnderlines(underlines, {
        existing,
        labeledTexts,
        minWidth: Math.max(40, minWidth),
        maxWidth: Math.max(520, maxWidth),
        pageHeight: grid.ys.length ? Math.max(...grid.ys) + 40 : 900,
      })
      if (fromUnder.length > 0) main = fromUnder
    }
    if (!main.length && fromFills.length > 0) main = fromFills
    if (!main.length) {
      const fromLines: PdfRect[] = []
      for (let i = 0; i < grid.xs.length - 1; i++) {
        for (let j = 0; j < grid.ys.length - 1; j++) {
          const cell = {
            x: grid.xs[i]!,
            y: grid.ys[j]!,
            width: grid.xs[i + 1]! - grid.xs[i]!,
            height: grid.ys[j + 1]! - grid.ys[j]!,
          }
          if (!sizeOk(cell)) continue
          if (cellLooksLabeled(cell, labeledTexts)) continue
          const insetted = insetRect(cell, inset)
          if (!isFree(insetted)) continue
          fromLines.push(insetted)
        }
      }
      main = fromLines
    }
  }

  // Merge printed checkbox squares with text/underline suggestions.
  const merged = [...checkboxFills]
  for (const r of main) {
    const cx = r.x + r.width / 2
    const cy = r.y + r.height / 2
    if (merged.some((m) => containsPoint(m, cx, cy) || rectsOverlap(m, r, -2))) continue
    merged.push(r)
  }
  return merged.sort((a, b) => b.y - a.y || a.x - b.x)
}
