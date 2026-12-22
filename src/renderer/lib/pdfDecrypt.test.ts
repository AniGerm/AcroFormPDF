import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_FIELD } from '../../shared/types'
import { extractFields, writeDocument } from './formIo'
import { preparePdfBytes } from './pdfDecrypt'

function toBuffer(bytes: Uint8Array | Buffer): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

const lkwOriginal = resolve(__dirname, '../../../T2testdata/untersuchungsbogen_lkw_fuehrerschein_neu.pdf')
const lkwBroken = resolve(__dirname, '../../../T2testdata/6-LKW_Untersuchungsbogen_Fuehrerschein-AUTO.pdf')

async function pageTextLens(bytes: Uint8Array): Promise<number[]> {
  const doc = await getDocument({
    data: bytes.slice(0),
    useSystemFonts: true,
    isEvalSupported: false,
    disableWorker: true,
  } as Parameters<typeof getDocument>[0]).promise
  const lens: number[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const tc = await page.getTextContent()
    lens.push(tc.items.map((it) => ('str' in it ? it.str : '')).join('').length)
  }
  return lens
}

describe('PDF decrypt', () => {
  it.skipIf(!existsSync(lkwOriginal))(
    'entschlüsselt das LKW-Original und liest Kontrollkästchen-Namen',
    async () => {
      const raw = toBuffer(readFileSync(lkwOriginal))
      const encrypted = await PDFDocument.load(raw.slice(0), { ignoreEncryption: true })
      expect(encrypted.isEncrypted).toBe(true)
      expect(encrypted.getForm().getFields()[0]?.getName()).not.toMatch(/Kontroll/)

      const plain = await preparePdfBytes(raw.slice(0))
      const doc = await PDFDocument.load(plain)
      expect(doc.isEncrypted).toBe(false)
      expect(doc.getPageCount()).toBe(4)

      const fields = await extractFields(plain.slice(0))
      expect(fields.length).toBe(30)
      expect(fields.some((f) => f.name.startsWith('Kontrollk'))).toBe(true)
      expect(fields.every((f) => f.name.startsWith('Kontrollk'))).toBe(true)

      const lens = await pageTextLens(new Uint8Array(plain))
      expect(lens).toHaveLength(4)
      expect(lens.every((n) => n > 50)).toBe(true)
    },
  )

  it.skipIf(!existsSync(lkwOriginal))(
    'behält LKW-Seiten und Feldnamen nach Speichern',
    async () => {
      const raw = toBuffer(readFileSync(lkwOriginal))
      const plain = await preparePdfBytes(raw.slice(0))
      const fields = await extractFields(plain.slice(0))
      const before = await pageTextLens(new Uint8Array(plain))
      const written = await writeDocument(
        plain.slice(0),
        fields.map((f, i) => ({ ...DEFAULT_FIELD, ...f, id: `lkw-${i}` })),
        [],
      )
      const saved = await PDFDocument.load(written)
      expect(saved.isEncrypted).toBe(false)
      const again = await extractFields(toBuffer(written))
      expect(again.map((f) => f.name).sort()).toEqual(fields.map((f) => f.name).sort())
      const after = await pageTextLens(written)
      expect(after).toEqual(before)
    },
  )

  it.skipIf(!existsSync(lkwBroken))(
    'repariert die gemischt gespeicherte LKW-Datei soweit möglich',
    async () => {
      const raw = toBuffer(readFileSync(lkwBroken))
      const repaired = await preparePdfBytes(raw.slice(0))
      const doc = await PDFDocument.load(repaired)
      expect(doc.isEncrypted).toBe(false)
      expect(doc.getPageCount()).toBe(4)
      const lens = await pageTextLens(new Uint8Array(repaired))
      expect(lens.every((n) => n > 50)).toBe(true)
    },
  )
})
