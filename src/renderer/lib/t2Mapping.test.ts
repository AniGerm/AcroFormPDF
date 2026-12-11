import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { DEFAULT_FIELD, type FormField } from '../../shared/types'
import { extractFields, writeDocument } from './formIo'
import {
  acroformSidecarFromFields,
  ensureMetaJsonPath,
  normalizeFieldsForPdf,
  t2MetaDocument,
  t2MetaJson,
  t2MetaPathForPdf,
  t2MetaPathInSubdir,
  t2MetaSuggestedName,
  t2PdfPathInPackage,
  t2ZipPathForPdf,
} from './t2Mapping'

function field(
  partial: Partial<FormField> & Pick<FormField, 'id' | 'name' | 'type' | 'pageIndex' | 'rect'>,
): FormField {
  return { ...DEFAULT_FIELD, ...partial }
}

describe('T2med Feldnamen', () => {
  it('trennt Text und Auswahl, statt sie am Punkt zu verschachteln', async () => {
    const prepared = normalizeFieldsForPdf([
      field({
        id: 'a',
        name: '${Patient.nachname}',
        type: 'text',
        pageIndex: 0,
        rect: { x: 72, y: 700, width: 160, height: 18 },
        value: 'Muster',
      }),
      field({
        id: 'b',
        name: '${Patient.geschlecht}',
        type: 'dropdown',
        pageIndex: 0,
        rect: { x: 72, y: 660, width: 160, height: 18 },
        options: ['m', 'w'],
        value: 'm',
      }),
    ])
    expect(prepared.map((f) => f.name)).toEqual(['Nachname', 'Geschlecht'])
    expect(prepared[0]?.placeholder).toBe('${Patient.nachname}')
    expect(prepared[1]?.placeholder).toBe('${Patient.geschlecht}')

    const doc = await PDFDocument.create()
    doc.addPage()
    const blank = await doc.save()
    const blankBuf = blank.buffer.slice(
      blank.byteOffset,
      blank.byteOffset + blank.byteLength,
    ) as ArrayBuffer
    const written = await writeDocument(blankBuf, prepared, [])
    const writtenBuf = written.buffer.slice(
      written.byteOffset,
      written.byteOffset + written.byteLength,
    ) as ArrayBuffer
    const again = await extractFields(writtenBuf)
    expect(again.map((f) => f.name).sort()).toEqual(['Geschlecht', 'Nachname'])
    expect(again.find((f) => f.name === 'Geschlecht')?.type).toBe('dropdown')
    expect(again.find((f) => f.name === 'Geschlecht')?.options).toEqual(['m', 'w'])
    expect(again.find((f) => f.name === 'Nachname')?.placeholder).toBe('${Patient.nachname}')

    const meta = t2MetaDocument(prepared)
    expect(meta.mapping).toEqual([
      {
        feldname: 'Nachname',
        platzhalter: '${Patient.nachname}',
        alternativbezeichnung: '',
      },
      {
        feldname: 'Geschlecht',
        platzhalter: '${Patient.geschlecht}',
        alternativbezeichnung: '',
      },
    ])
    expect(Object.keys(meta)).toEqual(['mapping'])
    expect(t2MetaJson(prepared)).not.toContain('acroform')
    expect(
      acroformSidecarFromFields([
        { ...prepared[0]!, icdKlartextFieldId: 'klar' },
        field({
          id: 'klar',
          name: 'Klartext',
          type: 'text',
          pageIndex: 0,
          rect: { x: 0, y: 0, width: 10, height: 10 },
        }),
      ]),
    ).toEqual({ icdKlartextByField: { Nachname: 'Klartext' } })
    expect(t2MetaPathForPdf('/tmp/Formular.pdf')).toBe('/tmp/Formular_meta.json')
    expect(t2MetaPathForPdf('/tmp/Formular.pdf', '.json')).toBe('/tmp/Formular.json')
    expect(t2MetaPathInSubdir('/tmp/Formular.pdf')).toBe('/tmp/Formular/Formular_meta.json')
    expect(t2PdfPathInPackage('/tmp/Formular.pdf')).toBe('/tmp/Formular/Formular.pdf')
    expect(t2PdfPathInPackage('/tmp/Formular/Formular.pdf')).toBe('/tmp/Formular/Formular.pdf')
    expect(t2ZipPathForPdf('/tmp/Formular.pdf')).toBe('/tmp/Formular.zip')
    expect(t2MetaSuggestedName('Formular.pdf')).toBe('Formular_meta.json')
    expect(ensureMetaJsonPath('/tmp/x.json')).toBe('/tmp/x_meta.json')
    expect(ensureMetaJsonPath('/tmp/x.json', '.json')).toBe('/tmp/x.json')
  })
})

describe('T2med Barthelindex ZIP Referenz', () => {
  it('entspricht Hersteller-Export schema', async () => {
    const { existsSync, readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const metaPath = resolve(__dirname, '../../../T2testdata/Barthelindex_meta.json')
    if (!existsSync(metaPath)) return
    const parsed = JSON.parse(readFileSync(metaPath, 'utf8')) as {
      mapping: { feldname: string; platzhalter: string; alternativbezeichnung: string }[]
    }
    expect(Array.isArray(parsed.mapping)).toBe(true)
    expect(parsed.mapping[0]).toHaveProperty('feldname')
    expect(parsed.mapping[0]).toHaveProperty('platzhalter')
    expect(parsed.mapping[0]).toHaveProperty('alternativbezeichnung')
  })
})
