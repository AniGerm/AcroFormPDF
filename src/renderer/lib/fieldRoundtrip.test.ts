import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DOC_META, DEFAULT_FIELD } from '../../shared/types'
import { extractFields, writeDocument } from './formIo'
import { normalizeFieldsForPdf, t2PdfPathInPackage } from './t2Mapping'

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

describe('Textfeld Roundtrip / Paketpfade', () => {
  it('behält neu angelegte Textfelder nach Speichern+Öffnen', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([595, 842])
    const blank = toBuffer(await doc.save())
    const prepared = normalizeFieldsForPdf([
      {
        ...DEFAULT_FIELD,
        id: 'a',
        name: '${Patient.nachname}',
        type: 'text',
        pageIndex: 0,
        rect: { x: 40, y: 700, width: 140, height: 16 },
        placeholder: '${Patient.nachname}',
        value: 'Muster',
      },
      {
        ...DEFAULT_FIELD,
        id: 'b',
        name: 'Freitext',
        type: 'text',
        pageIndex: 0,
        rect: { x: 40, y: 670, width: 140, height: 16 },
      },
    ])
    const written = await writeDocument(blank, prepared, [], { ...DEFAULT_DOC_META })
    const again = await extractFields(toBuffer(written))
    expect(again.map((f) => f.name).sort()).toEqual(['Freitext', 'Nachname'])
    expect(again.find((f) => f.name === 'Nachname')?.value).toBe('Muster')
  })

  it('übersteht Word-ähnliche Widgets ohne Appearance beim Rewrite', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([595, 842])
    const form = doc.getForm()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const tf = form.createTextField('Vorname')
    tf.addToPage(page, { x: 40, y: 700, width: 120, height: 14, font, borderWidth: 0 })
    tf.setText('Max')
    for (const w of tf.acroField.getWidgets()) {
      w.dict.delete(PDFName.of('AP'))
    }
    const src = toBuffer(await doc.save({ updateFieldAppearances: false }))
    const extracted = await extractFields(src.slice(0))
    expect(extracted.some((f) => f.name === 'Vorname')).toBe(true)
    const rewritten = await writeDocument(
      src.slice(0),
      [
        {
          ...DEFAULT_FIELD,
          id: '1',
          name: 'Vorname',
          type: 'text',
          pageIndex: 0,
          rect: extracted[0]!.rect,
          value: 'Erika',
        },
        {
          ...DEFAULT_FIELD,
          id: '2',
          name: 'Zusatz',
          type: 'text',
          pageIndex: 0,
          rect: { x: 40, y: 660, width: 120, height: 14 },
        },
      ],
      [],
      { ...DEFAULT_DOC_META },
    )
    const again = await extractFields(toBuffer(rewritten))
    expect(again.map((f) => f.name).sort()).toEqual(['Vorname', 'Zusatz'])
  })

  it('Paketpfad nestet nicht doppelt', () => {
    expect(t2PdfPathInPackage('/data/Formular.pdf')).toBe('/data/Formular/Formular.pdf')
    expect(t2PdfPathInPackage('/data/Formular/Formular.pdf')).toBe('/data/Formular/Formular.pdf')
  })
})
