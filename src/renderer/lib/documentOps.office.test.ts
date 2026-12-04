import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { DEFAULT_FIELD, type FormField } from '../../shared/types'
import { extractFields, writeFields } from './formIo'
import {
  applyChrome,
  deletePages,
  exportPdfALight,
  extractPages,
  flattenForm,
  getPageCount,
  insertBlankPage,
  mergePdfs,
  rotatePages,
} from './documentOps'
import { blankPdf, toArrayBuffer } from './testPdf'

describe('Office Viewer: Seiten & Dokument-Ops', () => {
  it('getPageCount, insertBlankPage, deletePages, extractPages, mergePdfs', async () => {
    let buf = await blankPdf(2)
    expect(await getPageCount(buf)).toBe(2)

    let out = await insertBlankPage(buf, 1)
    buf = toArrayBuffer(out)
    expect(await getPageCount(buf)).toBe(3)

    out = await deletePages(buf, [1])
    buf = toArrayBuffer(out)
    expect(await getPageCount(buf)).toBe(2)

    // letzte Seite darf nicht gelöscht werden, wenn nur eine übrig bliebe… hier 2 Seiten, eine löschen → 1
    out = await deletePages(buf, [0])
    buf = toArrayBuffer(out)
    expect(await getPageCount(buf)).toBe(1)

    // letzte verbleibende Seite bleibt erhalten
    out = await deletePages(buf, [0])
    expect(await getPageCount(toArrayBuffer(out))).toBe(1)

    const three = await blankPdf(3)
    const extracted = await extractPages(three, [0, 2])
    expect(await getPageCount(toArrayBuffer(extracted))).toBe(2)

    const a = await blankPdf(1)
    const b = await blankPdf(2)
    const merged = await mergePdfs([a, b])
    expect(await getPageCount(toArrayBuffer(merged))).toBe(3)
  })

  it('rotatePages dreht Seitenwinkel', async () => {
    const buf = await blankPdf(1)
    const rotated = await rotatePages(buf, [0], 90)
    const doc = await PDFDocument.load(rotated)
    expect(doc.getPage(0).getRotation().angle).toBe(90)

    const again = await rotatePages(toArrayBuffer(rotated), [0], 90)
    const doc2 = await PDFDocument.load(again)
    expect(doc2.getPage(0).getRotation().angle).toBe(180)
  })

  it('applyChrome schreibt Header/Footer/Wasserzeichen', async () => {
    const buf = await blankPdf(1)
    const out = await applyChrome(buf, {
      headerText: 'Praxis Kopf',
      footerText: 'Seite Fuß',
      watermarkText: 'ENTWURF',
      watermarkOpacity: 0.2,
    })
    expect(out.byteLength).toBeGreaterThan(buf.byteLength)
    // noop ohne Texte
    const same = await applyChrome(buf, {
      headerText: '',
      footerText: '',
      watermarkText: '',
      watermarkOpacity: 0.18,
    })
    expect(same.byteLength).toBe(buf.byteLength)
  })

  it('flattenForm entfernt AcroForm-Felder, PDF/A-light setzt Producer', async () => {
    const source = await blankPdf(1)
    const fields: FormField[] = [
      {
        ...DEFAULT_FIELD,
        id: 't1',
        name: 'name',
        type: 'text',
        pageIndex: 0,
        rect: { x: 72, y: 700, width: 200, height: 20 },
        value: 'Test',
      },
    ]
    const withFields = toArrayBuffer(await writeFields(source, fields))
    expect((await extractFields(withFields)).length).toBe(1)

    const flat = toArrayBuffer(await flattenForm(withFields))
    expect((await extractFields(flat)).length).toBe(0)

    const pdfa = await exportPdfALight(withFields)
    const doc = await PDFDocument.load(pdfa)
    expect(doc.getSubject()).toContain('PDF/A-light')
    expect(doc.getCreator()).toContain('PDF/A-light')
    expect((await extractFields(toArrayBuffer(pdfa))).length).toBe(0)
  })
})
