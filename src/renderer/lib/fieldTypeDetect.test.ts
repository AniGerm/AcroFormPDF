import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFTextField } from 'pdf-lib'
import { extractFields } from './formIo'

describe('field type detect', () => {
  it('extractFields uses instanceof-safe detection on insulin PDF', async () => {
    const pdfPath = resolve(
      __dirname,
      '../../../T2testdata/1-Insulinschema-AUTO/1-Insulinschema-AUTO.pdf',
    )
    const bytes = readFileSync(pdfPath)
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const doc = await PDFDocument.load(buf.slice(0), { ignoreEncryption: true })
    const raw = doc.getForm().getFields()
    expect(raw.length).toBeGreaterThanOrEqual(40)
    expect(raw.every((f) => f instanceof PDFTextField)).toBe(true)

    const extracted = await extractFields(buf.slice(0))
    expect(extracted.length).toBe(raw.length)
    expect(extracted.every((f) => f.type === 'text')).toBe(true)
  })
})
