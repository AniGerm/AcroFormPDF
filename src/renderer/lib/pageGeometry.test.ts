import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  cellLooksLabeled,
  clusterPositions,
  extractLineGrid,
  fitRectToCell,
  suggestEmptyCells,
  suggestFromUnderlines,
} from './pageGeometry'

describe('pageGeometry', () => {
  it('clusterPositions merges double/triple rules', () => {
    expect(clusterPositions([10, 11.5, 13, 50, 51], 5.5).map((v) => +v.toFixed(2))).toEqual([
      11.5, 50.5,
    ])
  })

  it('fitRectToCell finds enclosing cell with inset for tiny click', () => {
    const grid = {
      xs: [50, 150, 250],
      ys: [100, 120, 140],
      cellFills: [],
    }
    const fitted = fitRectToCell({ x: 60, y: 105, width: 20, height: 10 }, grid, {
      inset: 2,
      maxCellHeight: 30,
    })
    expect(fitted).toEqual({ x: 52, y: 102, width: 96, height: 16 })
  })

  it('fitRectToCell prefers cell fills over line grid', () => {
    const grid = {
      xs: [50, 250],
      ys: [100, 140],
      cellFills: [{ x: 80, y: 108, width: 40, height: 16 }],
    }
    const fitted = fitRectToCell({ x: 90, y: 110, width: 10, height: 8 }, grid, {
      inset: 1,
    })
    expect(fitted).toEqual({ x: 81, y: 109, width: 38, height: 14 })
  })

  it('fitRectToCell rejects huge expansion of a drawn rect', () => {
    const grid = { xs: [50, 250], ys: [100, 140], cellFills: [] }
    const fitted = fitRectToCell({ x: 80, y: 110, width: 40, height: 16 }, grid, {
      inset: 1.5,
      maxCellWidth: 280,
      maxCellHeight: 48,
      maxSizeRatio: 2.2,
    })
    // Cell is 200×40 — more than 2.2× drawn 40×16 → reject
    expect(fitted).toBeNull()
  })

  it('fitRectToCell returns null without enough lines', () => {
    expect(
      fitRectToCell({ x: 10, y: 10, width: 20, height: 10 }, { xs: [0], ys: [0, 10], cellFills: [] }),
    ).toBeNull()
  })

  it('suggestEmptyCells skips occupied fills', () => {
    const grid = {
      xs: [],
      ys: [],
      cellFills: [
        { x: 50, y: 100, width: 60, height: 16 },
        { x: 120, y: 100, width: 60, height: 16 },
      ],
    }
    const suggestions = suggestEmptyCells(grid, {
      existing: [{ x: 50, y: 100, width: 60, height: 16 }],
      inset: 1,
    })
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0]!.x).toBeCloseTo(121, 0)
  })

  it('suggestFromUnderlines places fields above the stroke', () => {
    const blanks = suggestFromUnderlines(
      [
        { x: 100, y: 200, width: 150, height: 0.7 },
        { x: 100, y: 200.5, width: 150, height: 0.7 }, // duplicate
        { x: 280, y: 200, width: 120, height: 0.7 },
      ],
      {
        labeledTexts: [{ x: 100, y: 185, width: 40, height: 10, text: '(Name)' }],
      },
    )
    expect(blanks).toHaveLength(2)
    expect(blanks[0]!.y).toBeGreaterThan(200)
    expect(blanks[0]!.height).toBe(14)
  })

  it('suggestEmptyCells skips cells with header text', () => {
    const grid = {
      xs: [],
      ys: [],
      cellFills: [
        { x: 50, y: 100, width: 60, height: 16 },
        { x: 120, y: 100, width: 60, height: 16 },
      ],
    }
    expect(
      cellLooksLabeled(
        { x: 50, y: 100, width: 60, height: 16 },
        [{ x: 55, y: 102, width: 40, height: 10, text: 'Datum' }],
      ),
    ).toBe(true)
    const suggestions = suggestEmptyCells(grid, {
      inset: 1,
      labeledTexts: [{ x: 55, y: 102, width: 40, height: 10, text: 'Datum' }],
    })
    expect(suggestions).toHaveLength(1)
    expect(suggestions[0]!.x).toBeCloseTo(121, 0)
  })

  it('extractLineGrid merges thin table rules from synthetic ops', () => {
    const OPS = {
      save: 10,
      restore: 11,
      transform: 12,
      constructPath: 91,
      rectangle: 19,
      moveTo: 13,
      lineTo: 14,
    }
    const fnArray = [
      OPS.constructPath,
      OPS.constructPath,
      OPS.constructPath,
      OPS.constructPath,
    ]
    const argsArray = [
      [[19], [40, 99.5, 160, 1]],
      [[19], [40, 129.5, 160, 1]],
      [[19], [39.5, 100, 1, 30]],
      [[19], [199.5, 100, 1, 30]],
    ]
    const grid = extractLineGrid(fnArray, argsArray, OPS, { width: 595, height: 842 })
    expect(grid.xs.length).toBeGreaterThanOrEqual(2)
    expect(grid.ys.length).toBeGreaterThanOrEqual(2)
    const cell = fitRectToCell({ x: 80, y: 110, width: 20, height: 10 }, grid, {
      inset: 1.5,
      maxCellHeight: 48,
    })
    expect(cell).not.toBeNull()
    expect(cell!.width).toBeGreaterThan(100)
    expect(cell!.height).toBeGreaterThan(20)
  })

  const barthel = resolve(__dirname, '../../../T2testdata/Barthelindex.pdf')
  it.skipIf(!existsSync(barthel))(
    'extractLineGrid finds table lines in Barthelindex.pdf',
    async () => {
      const data = new Uint8Array(readFileSync(barthel))
      const pdf = await pdfjs.getDocument({
        data,
        useSystemFonts: true,
        isEvalSupported: false,
      }).promise
      const page = await pdf.getPage(1)
      const viewport = page.getViewport({ scale: 1 })
      const opList = await page.getOperatorList()
      const grid = extractLineGrid(opList.fnArray, opList.argsArray, pdfjs.OPS, {
        width: viewport.width,
        height: viewport.height,
      })
      expect(grid.ys.length).toBeGreaterThan(3)
      // Verticals often come from H-rule endpoints / row fills.
      expect(grid.xs.length).toBeGreaterThan(1)
    },
  )

  const falithrom = resolve(
    '/home/max/Downloads/Falithrom-Ausweis Praxis Dres. med. Kittner und Hartig/Falithrom-Ausweis Praxis Dres. med. Kittner und Hartig.pdf',
  )
  it.skipIf(!existsSync(falithrom))(
    'suggestEmptyCells finds Falithrom table cells',
    async () => {
      const data = new Uint8Array(readFileSync(falithrom))
      const pdf = await pdfjs.getDocument({
        data,
        useSystemFonts: true,
        isEvalSupported: false,
      }).promise
      const page = await pdf.getPage(1)
      const viewport = page.getViewport({ scale: 1 })
      const opList = await page.getOperatorList()
      const grid = extractLineGrid(opList.fnArray, opList.argsArray, pdfjs.OPS, {
        width: viewport.width,
        height: viewport.height,
      })
      expect(grid.cellFills.length).toBeGreaterThan(20)
      // Clustered verticals should not leave ~3pt gaps.
      for (let i = 1; i < grid.xs.length; i++) {
        expect(grid.xs[i]! - grid.xs[i - 1]!).toBeGreaterThan(5)
      }
      const suggestions = suggestEmptyCells(grid, { existing: [] })
      expect(suggestions.length).toBeGreaterThan(40)
      const dayish = suggestions.filter((s) => s.width >= 35 && s.width <= 55)
      expect(dayish.length).toBeGreaterThan(20)
    },
  )

  const schengen = resolve(__dirname, '../../../T2testdata/reise_scheng_formula.pdf')
  it.skipIf(!existsSync(schengen))(
    'suggestEmptyCells finds Schengen underline blanks',
    async () => {
      const data = new Uint8Array(readFileSync(schengen))
      const pdf = await pdfjs.getDocument({
        data,
        useSystemFonts: true,
        isEvalSupported: false,
      }).promise
      const page = await pdf.getPage(1)
      const viewport = page.getViewport({ scale: 1 })
      const opList = await page.getOperatorList()
      const text = await page.getTextContent()
      const grid = extractLineGrid(opList.fnArray, opList.argsArray, pdfjs.OPS, {
        width: viewport.width,
        height: viewport.height,
      })
      expect(grid.cellFills.length).toBe(0)
      expect((grid.underlines ?? []).length).toBeGreaterThan(20)
      const labeled = text.items
        .map((item) => {
          if (!('str' in item) || !item.str?.trim()) return null
          const t = item.transform as number[]
          const fh = Math.abs(Number(t[3]) || Number(t[0]) || 10)
          return {
            x: Number(t[4]),
            y: Number(t[5]) - fh * 0.2,
            width: Math.max(4, Number((item as { width?: number }).width) || item.str.length * fh * 0.5),
            height: fh * 1.1,
            text: item.str.trim(),
          }
        })
        .filter((v): v is NonNullable<typeof v> => !!v)
      const suggestions = suggestEmptyCells(grid, { labeledTexts: labeled })
      // Underline blanks above black rules — Name/Vorname/etc.
      expect(suggestions.length).toBeGreaterThan(15)
      const nameish = suggestions.filter((s) => s.width >= 100 && s.width <= 220 && s.height <= 22)
      expect(nameish.length).toBeGreaterThan(5)
    },
  )
})
