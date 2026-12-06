import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DOC_META, DEFAULT_FIELD, type FormField } from '../../shared/types'
import { extractFields, writeDocument } from './formIo'

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function field(
  partial: Partial<FormField> & Pick<FormField, 'id' | 'name' | 'type' | 'pageIndex' | 'rect'>,
): FormField {
  return { ...DEFAULT_FIELD, ...partial }
}

const insulinPath = resolve(
  __dirname,
  '../../../T2testdata/1-Insulinschema-AUTO/1-Insulinschema-AUTO.pdf',
)

describe('1-Insulinschema-AUTO reopen', () => {
  it.skipIf(!existsSync(insulinPath))(
    'extractFields liest die gespeicherten Textfelder',
    async () => {
      const bytes = readFileSync(insulinPath)
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      const fields = await extractFields(buf)
      expect(fields.length).toBeGreaterThanOrEqual(40)
      expect(fields.some((f) => f.name === 'Vollständiger Name')).toBe(true)
      expect(fields.some((f) => f.name === 'Geburtsdatum')).toBe(true)
    },
  )

  it.skipIf(!existsSync(insulinPath))(
    'writeDocument + extractFields behält die Feldanzahl',
    async () => {
      const bytes = readFileSync(insulinPath)
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      const extracted = await extractFields(buf.slice(0))
      expect(extracted.length).toBeGreaterThanOrEqual(40)

      const rewritten = await writeDocument(
        buf.slice(0),
        extracted.map((f, i) =>
          field({
            ...f,
            id: `insulin-${i}`,
          }),
        ),
        [],
        { ...DEFAULT_DOC_META },
      )
      const again = await extractFields(toBuffer(rewritten))
      expect(again.length).toBe(extracted.length)
    },
  )
})
