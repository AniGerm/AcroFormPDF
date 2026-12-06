import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { extractLineGrid, fitRectToCell } from './pageGeometry'

describe('pageGeometry', () => {
  it('fitRectToCell finds enclosing cell with inset', () => {
    const grid = {
      xs: [50, 150, 250],
      ys: [100, 120, 140],
    }
    const fitted = fitRectToCell({ x: 60, y: 105, width: 20, height: 10 }, grid, 2)
    expect(fitted).toEqual({ x: 52, y: 102, width: 96, height: 16 })
  })

  it('fitRectToCell returns null without enough lines', () => {
    expect(fitRectToCell({ x: 10, y: 10, width: 20, height: 10 }, { xs: [0], ys: [0, 10] })).toBeNull()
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
    // Cell (40,100)-(200,200): two H rules + two V rules as thin rects.
    const fnArray = [
      OPS.constructPath,
      OPS.constructPath,
      OPS.constructPath,
      OPS.constructPath,
    ]
    const argsArray = [
      [[19], [40, 99.5, 160, 1]],
      [[19], [40, 199.5, 160, 1]],
      [[19], [39.5, 100, 1, 100]],
      [[19], [199.5, 100, 1, 100]],
    ]
    const grid = extractLineGrid(fnArray, argsArray, OPS, { width: 595, height: 842 })
    expect(grid.xs.length).toBeGreaterThanOrEqual(2)
    expect(grid.ys.length).toBeGreaterThanOrEqual(2)
    const cell = fitRectToCell({ x: 80, y: 140, width: 30, height: 12 }, grid, 1.5)
    expect(cell).not.toBeNull()
    expect(cell!.width).toBeGreaterThan(100)
    expect(cell!.height).toBeGreaterThan(80)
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
      expect(grid.xs.length).toBeGreaterThan(3)
      expect(grid.ys.length).toBeGreaterThan(3)
      const fitted = fitRectToCell(
        { x: 80, y: 770, width: 40, height: 8 },
        grid,
        1.5,
      )
      expect(fitted).not.toBeNull()
      expect(fitted!.width).toBeGreaterThan(40)
    },
  )
})
