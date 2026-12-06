import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { DEFAULT_FIELD, type FormField } from '../../shared/types'
import { extractFields, writeDocument } from './formIo'
import {
  ensureMetaJsonPath,
  normalizeFieldsForPdf,
  t2MetaDocument,
  t2MetaPathForPdf,
  t2MetaSuggestedName,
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
    expect(meta.Platzhalterzuordnungen).toEqual([
      {
        Feldname: 'Nachname',
        AlternativeBezeichnung: 'Nachname',
        Platzhalterzuordnung: '${Patient.nachname}',
      },
      {
        Feldname: 'Geschlecht',
        AlternativeBezeichnung: 'Geschlecht',
        Platzhalterzuordnung: '${Patient.geschlecht}',
      },
    ])
    expect(t2MetaPathForPdf('/tmp/Formular.pdf')).toBe('/tmp/Formular.json')
    expect(t2MetaPathForPdf('/tmp/Formular.pdf', '.Meta.JSON')).toBe(
      '/tmp/Formular.Meta.JSON',
    )
    expect(t2MetaSuggestedName('Formular.pdf')).toBe('Formular.json')
    expect(ensureMetaJsonPath('/tmp/x.json')).toBe('/tmp/x.json')
    expect(ensureMetaJsonPath('/tmp/x.json', '.Meta.JSON')).toBe('/tmp/x.Meta.JSON')
  })
})
