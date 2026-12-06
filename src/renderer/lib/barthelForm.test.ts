import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DOC_META, DEFAULT_FIELD, type FormField } from '../../shared/types'
import { extractFields, getPageSizes, writeDocument } from './formIo'

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function field(
  partial: Partial<FormField> & Pick<FormField, 'id' | 'name' | 'type' | 'pageIndex' | 'rect'>,
): FormField {
  return { ...DEFAULT_FIELD, ...partial }
}

/** Word-style text widget: field == widget, no /AP appearance stream. */
async function wordLikePdfWithoutAppearances(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  const form = doc.getForm()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const tf = form.createTextField('Vorname')
  tf.addToPage(page, {
    x: 100,
    y: 700,
    width: 160,
    height: 14,
    font,
    borderWidth: 0,
  })
  tf.setText('Max')
  for (const w of tf.acroField.getWidgets()) {
    w.dict.delete(PDFName.of('AP'))
  }
  tf.acroField.dict.set(PDFName.of('DA'), PDFString.of('/Helv 10 Tf 0 g'))
  const saved = await doc.save({ updateFieldAppearances: false })
  return toBuffer(saved)
}

describe('Word/T2med AcroForm ohne /AP/N', () => {
  it('extractFields liest Widgets ohne Appearance', async () => {
    const source = await wordLikePdfWithoutAppearances()
    const fields = await extractFields(source)
    expect(fields).toHaveLength(1)
    expect(fields[0]?.name).toBe('Vorname')
    expect(fields[0]?.value).toBe('Max')
    expect(fields[0]?.fontSize).toBe(10)
  })

  it('writeDocument entfernt und schreibt Felder trotz fehlendem /AP/N', async () => {
    const source = await wordLikePdfWithoutAppearances()
    const extracted = await extractFields(source)
    expect(extracted.length).toBe(1)

    const rewritten = await writeDocument(
      source,
      [
        field({
          id: 'f1',
          name: 'Vorname',
          type: 'text',
          pageIndex: 0,
          rect: extracted[0]!.rect,
          value: 'Erika',
        }),
      ],
      [],
      { ...DEFAULT_DOC_META },
    )

    const again = await extractFields(toBuffer(rewritten))
    expect(again).toHaveLength(1)
    expect(again[0]?.name).toBe('Vorname')
    expect(again[0]?.value).toBe('Erika')
  })
})

const barthelPath = resolve(__dirname, '../../../T2testdata/Barthelindex.pdf')

describe.runIf(existsSync(barthelPath))('T2med Barthelindex Sample', () => {
  function loadBarthel(): ArrayBuffer {
    const bytes = readFileSync(barthelPath)
    return toBuffer(bytes)
  }

  it('öffnet Seiten und erkennt alle AcroForm-Felder', async () => {
    const src = loadBarthel()
    const sizes = await getPageSizes(src.slice(0))
    expect(sizes).toHaveLength(1)

    const fields = await extractFields(src.slice(0))
    expect(fields.length).toBeGreaterThanOrEqual(19)
    expect(fields.some((f) => f.name === 'Vorname' && f.type === 'text')).toBe(true)
    expect(fields.some((f) => f.name === 'Dropdown2' && f.type === 'dropdown')).toBe(true)
    expect(fields.some((f) => f.name === 'Text3' && f.type === 'text')).toBe(true)
  })

  it('writeDocument Roundtrip behält Feldnamen', async () => {
    const src = loadBarthel()
    const fields = await extractFields(src.slice(0))
    const written = await writeDocument(src.slice(0), fields, [], { ...DEFAULT_DOC_META })
    const again = await extractFields(toBuffer(written))
    const names = new Set(again.map((f) => f.name))
    for (const f of fields) {
      expect(names.has(f.name)).toBe(true)
    }
  })
})
