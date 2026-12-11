import * as pdfjs from 'pdfjs-dist'
import { describe, expect, it } from 'vitest'
import {
  createAnnotationId,
  DEFAULT_DOC_META,
  DEFAULT_FIELD,
  defaultFieldName,
  fieldsToCsv,
  snapRect,
  type Annotation,
  type FormField,
} from '../../shared/types'
import { dataUrlToBytes, isJpegDataUrl } from '../../shared/dataUrl'
import { applyValuesToFields } from './fdf'
import { extractFields, writeDocument } from './formIo'
import { HistoryStack } from './history'
import { pdfRectToScreen, screenRectToPdf } from './coords'
import { extractBookmarks } from './outlines'
import { findTextHitsOnPage, searchPdf } from './search'
import { blankPdf, pdfWithText, toArrayBuffer } from './testPdf'

function ann(partial: Partial<Annotation> & Pick<Annotation, 'type' | 'rect'>): Annotation {
  return {
    id: createAnnotationId(),
    pageIndex: 0,
    color: '#ffe066',
    text: '',
    author: 'Test',
    createdAt: new Date().toISOString(),
    points: [],
    strokeWidth: 2,
    stampKind: 'approved',
    fillOpacity: 0.15,
    arrowHead: 'triangle',
    ...partial,
  }
}

describe('Office Viewer: Koordinaten, Snap, History, CSV', () => {
  it('pdfRectToScreen ↔ screenRectToPdf Roundtrip', () => {
    const pageHeight = 841.89
    const scale = 1.25
    const pdf = { x: 72, y: 700, width: 120, height: 24 }
    const screen = pdfRectToScreen(pdf, pageHeight, scale)
    const back = screenRectToPdf(screen, pageHeight, scale)
    expect(back.x).toBeCloseTo(pdf.x, 5)
    expect(back.y).toBeCloseTo(pdf.y, 5)
    expect(back.width).toBeCloseTo(pdf.width, 5)
    expect(back.height).toBeCloseTo(pdf.height, 5)
  })

  it('snapRect rastet auf Grid', () => {
    const snapped = snapRect({ x: 73, y: 701, width: 19, height: 11 }, 8, true)
    expect(snapped).toEqual({ x: 72, y: 704, width: 16, height: 8 })
    expect(snapRect({ x: 73, y: 701, width: 19, height: 11 }, 8, false)).toEqual({
      x: 73,
      y: 701,
      width: 19,
      height: 11,
    })
  })

  it('HistoryStack undo/redo und CSV-Export', () => {
    const hist = new HistoryStack()
    const a = {
      fields: [] as FormField[],
      annotations: [] as Annotation[],
      meta: { ...DEFAULT_DOC_META },
      pageOrder: null,
    }
    const b = {
      ...a,
      fields: [
        {
          ...DEFAULT_FIELD,
          id: '1',
          name: 'x',
          type: 'text' as const,
          pageIndex: 0,
          rect: { x: 0, y: 0, width: 10, height: 10 },
          value: 'v1',
        },
      ],
    }
    hist.push(a)
    expect(hist.canUndo).toBe(true)
    const undone = hist.undo(b)
    expect(undone?.fields.length).toBe(0)
    const redone = hist.redo(undone!)
    expect(redone?.fields[0]?.value).toBe('v1')

    expect(defaultFieldName('text', ['Text1'])).toBe('Text2')
    const csv = fieldsToCsv(b.fields)
    expect(csv.split('\n')[0]).toContain('name,type,page')
    expect(csv).toContain('"x","text"')
  })

  it('Bild-Data-URL Decode (Export-Pfad)', () => {
    // 1x1 PNG
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const bytes = dataUrlToBytes(png)
    expect(bytes[0]).toBe(0x89)
    expect(bytes[1]).toBe(0x50)
    expect(isJpegDataUrl(png)).toBe(false)
    expect(isJpegDataUrl('data:image/jpeg;base64,xx')).toBe(true)
    expect(() => dataUrlToBytes('not-a-data-url')).toThrow()
  })
})

describe('Office Viewer: Suche, Bookmarks, Annotationen', () => {
  it('findTextHitsOnPage findet alle Vorkommen mit Rect', () => {
    const hits = findTextHitsOnPage(
      [
        { str: 'Alpha ', x: 72, y: 700, w: 40, h: 12 },
        { str: 'Test ', x: 112, y: 700, w: 30, h: 12 },
        { str: 'und Test Ende', x: 72, y: 680, w: 90, h: 12 },
      ],
      'test',
      0,
    )
    expect(hits).toHaveLength(2)
    expect(hits[0]!.rect).toBeTruthy()
    expect(hits[0]!.rect!.width).toBeGreaterThan(0)
    expect(hits[1]!.pageIndex).toBe(0)
  })

  it('searchPdf findet Text über Seiten', async () => {
    const buf = await pdfWithText(
      [
        { text: 'Patientenakte Mustermann', pageIndex: 0, y: 700 },
        { text: 'Befund Labor Labor', pageIndex: 1, y: 700 },
      ],
      2,
    )
    const hits = await searchPdf(buf, 'patient')
    expect(hits.length).toBeGreaterThanOrEqual(1)
    expect(hits[0]!.pageIndex).toBe(0)
    expect(hits[0]!.text.toLowerCase()).toContain('patient')
    expect(hits[0]!.rect).toBeTruthy()

    expect(await searchPdf(buf, '   ')).toEqual([])
    const labor = await searchPdf(buf, 'Labor')
    expect(labor.length).toBeGreaterThanOrEqual(2)
    expect(labor.every((h) => h.pageIndex === 1)).toBe(true)
  })

  it('extractBookmarks liefert leer ohne Outline', async () => {
    const buf = await blankPdf(1)
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(buf.slice(0)),
      useSystemFonts: true,
      isEvalSupported: false,
      disableWorker: true,
    } as Parameters<typeof pdfjs.getDocument>[0]).promise
    expect(await extractBookmarks(pdf)).toEqual([])
  })

  it('writeDocument backt alle Annotationstypen ohne Felder zu verlieren', async () => {
    const source = await blankPdf(1)
    const fields: FormField[] = [
      {
        ...DEFAULT_FIELD,
        id: 't1',
        name: 'notizfeld',
        type: 'text',
        pageIndex: 0,
        rect: { x: 72, y: 750, width: 180, height: 20 },
        value: 'bleibt',
      },
    ]
    const annotations: Annotation[] = [
      ann({ type: 'highlight', rect: { x: 72, y: 700, width: 100, height: 14 } }),
      ann({ type: 'underline', rect: { x: 72, y: 680, width: 100, height: 12 } }),
      ann({ type: 'strike', rect: { x: 72, y: 660, width: 100, height: 12 } }),
      ann({ type: 'rect', rect: { x: 72, y: 620, width: 80, height: 40 } }),
      ann({ type: 'ellipse', rect: { x: 180, y: 620, width: 60, height: 40 } }),
      ann({ type: 'arrow', rect: { x: 72, y: 560, width: 80, height: 30 } }),
      ann({
        type: 'ink',
        rect: { x: 72, y: 500, width: 80, height: 40 },
        points: [
          { x: 72, y: 500 },
          { x: 100, y: 520 },
          { x: 130, y: 505 },
        ],
      }),
      ann({
        type: 'note',
        rect: { x: 72, y: 450, width: 120, height: 36 },
        text: 'Kommentar Praxis',
        noteStyle: 'box',
      }),
      ann({
        type: 'note',
        rect: { x: 320, y: 430, width: 170, height: 64 },
        text: 'Fahnentext Stelle',
        noteStyle: 'flag',
        color: '#f76707',
      }),
      ann({
        type: 'textbox',
        rect: { x: 220, y: 450, width: 120, height: 36 },
        text: 'Textbox Inhalt',
      }),
      ann({ type: 'stamp', rect: { x: 72, y: 400, width: 100, height: 28 }, stampKind: 'approved' }),
      ann({ type: 'redact', rect: { x: 72, y: 360, width: 90, height: 20 }, color: '#000000' }),
    ]

    const written = toArrayBuffer(await writeDocument(source, fields, annotations))
    const extracted = await extractFields(written)
    expect(extracted).toHaveLength(1)
    expect(extracted[0]!.value).toBe('bleibt')
    expect(await searchPdf(written, 'Kommentar')).toHaveLength(1)
    expect(await searchPdf(written, 'Fahnentext')).toHaveLength(1)
    expect(await searchPdf(written, 'Textbox')).toHaveLength(1)
  })

  it('applyValuesToFields für FDF-Import-Pfad', () => {
    const fields: FormField[] = [
      {
        ...DEFAULT_FIELD,
        id: '1',
        name: 'name',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
      },
      {
        ...DEFAULT_FIELD,
        id: '2',
        name: 'ok',
        type: 'checkbox',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
      },
      {
        ...DEFAULT_FIELD,
        id: '3',
        name: 'geschlecht_m',
        type: 'radio',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        radioGroup: 'geschlecht',
        exportValue: 'm',
      },
    ]
    const applied = applyValuesToFields(fields, { name: 'Anna', ok: 'Yes', geschlecht: 'm' })
    expect(applied[0]!.value).toBe('Anna')
    expect(applied[1]!.checked).toBe(true)
    expect(applied[2]!.checked).toBe(true)
  })
})
