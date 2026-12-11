import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { DEFAULT_FIELD, type FormField } from '../../shared/types'
import { fieldsToFdf, fieldsToXfdf, parseFieldValues } from './fdf'
import {
  evaluateCalculations,
  extractFields,
  getPageSizes,
  resetFormValues,
  writeDocument,
  writeFields,
} from './formIo'

function field(partial: Partial<FormField> & Pick<FormField, 'id' | 'name' | 'type' | 'pageIndex' | 'rect'>): FormField {
  return { ...DEFAULT_FIELD, ...partial }
}

async function blankPdf(pages = 1): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([595.28, 841.89])
  const bytes = await doc.save()
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer
}

function byName(fields: FormField[], name: string): FormField {
  const found = fields.find((f) => f.name === name)
  if (!found) throw new Error(`Feld fehlt: ${name} (haben: ${fields.map((f) => f.name).join(', ')})`)
  return found
}

function approxRect(
  actual: FormField['rect'],
  expected: FormField['rect'],
  tol = 1,
): void {
  expect(Math.abs(actual.x - expected.x)).toBeLessThanOrEqual(tol)
  expect(Math.abs(actual.y - expected.y)).toBeLessThanOrEqual(tol)
  expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(tol)
  expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(tol)
}

describe('AcroForm Kern: schreiben → lesen', () => {
  it('roundtrip aller Feldtypen inkl. Werte und Geometrie', async () => {
    const source = await blankPdf()
    const sizes = await getPageSizes(source)
    expect(sizes[0]?.width).toBeCloseTo(595.28, 1)

    const placed: FormField[] = [
      field({
        id: 't1',
        name: 'patient_name',
        type: 'text',
        pageIndex: 0,
        rect: { x: 72, y: 700, width: 220, height: 22 },
        value: 'Max Mustermann',
        required: true,
        tooltip: 'Patientenname',
        tabOrder: 1,
      }),
      field({
        id: 'd1',
        name: 'versicherung',
        type: 'dropdown',
        pageIndex: 0,
        rect: { x: 72, y: 660, width: 180, height: 22 },
        options: ['GKV', 'PKV', 'Selbstzahler'],
        value: 'GKV',
        tabOrder: 2,
      }),
      field({
        id: 'l1',
        name: 'diagnose',
        type: 'listbox',
        pageIndex: 0,
        rect: { x: 72, y: 560, width: 200, height: 72 },
        options: ['A00', 'B00', 'C00'],
        value: 'B00',
        tabOrder: 3,
      }),
      field({
        id: 'c1',
        name: 'einwilligung',
        type: 'checkbox',
        pageIndex: 0,
        rect: { x: 72, y: 520, width: 16, height: 16 },
        checked: true,
        tabOrder: 4,
      }),
      field({
        id: 'r1',
        name: 'geschlecht_m',
        type: 'radio',
        pageIndex: 0,
        rect: { x: 72, y: 480, width: 16, height: 16 },
        radioGroup: 'geschlecht',
        exportValue: 'm',
        checked: true,
        tabOrder: 5,
      }),
      field({
        id: 'r2',
        name: 'geschlecht_w',
        type: 'radio',
        pageIndex: 0,
        rect: { x: 100, y: 480, width: 16, height: 16 },
        radioGroup: 'geschlecht',
        exportValue: 'w',
        checked: false,
        tabOrder: 6,
      }),
      field({
        id: 'b1',
        name: 'ok_button',
        type: 'button',
        pageIndex: 0,
        rect: { x: 72, y: 430, width: 80, height: 24 },
        buttonLabel: 'OK',
        tabOrder: 7,
      }),
      field({
        id: 's1',
        name: 'arzt_sig',
        type: 'signature',
        pageIndex: 0,
        rect: { x: 72, y: 360, width: 180, height: 40 },
        value: 'Dr. Test',
        tabOrder: 8,
      }),
    ]

    const written = await writeFields(source, placed)
    const writtenBuf = written.buffer.slice(
      written.byteOffset,
      written.byteOffset + written.byteLength,
    ) as ArrayBuffer

    const extracted = await extractFields(writtenBuf)
    const names = extracted.map((f) => f.name).sort()
    expect(names).toEqual(
      [
        'arzt_sig',
        'diagnose',
        'einwilligung',
        'geschlecht_m',
        'geschlecht_w',
        'ok_button',
        'patient_name',
        'versicherung',
      ].sort(),
    )

    const text = byName(extracted, 'patient_name')
    expect(text.type).toBe('text')
    expect(text.value).toBe('Max Mustermann')
    expect(text.required).toBe(true)
    approxRect(text.rect, placed[0]!.rect)

    const dd = byName(extracted, 'versicherung')
    expect(dd.type).toBe('dropdown')
    expect(dd.options).toEqual(['GKV', 'PKV', 'Selbstzahler'])
    expect(dd.value).toBe('GKV')

    const lb = byName(extracted, 'diagnose')
    expect(lb.type).toBe('listbox')
    expect(lb.value).toBe('B00')

    expect(byName(extracted, 'einwilligung').checked).toBe(true)

    const rm = byName(extracted, 'geschlecht_m')
    const rw = byName(extracted, 'geschlecht_w')
    expect(rm.type).toBe('radio')
    expect(rm.radioGroup).toBe('geschlecht')
    expect(rm.exportValue).toBe('m')
    expect(rm.checked).toBe(true)
    expect(rw.checked).toBe(false)

    expect(byName(extracted, 'ok_button').type).toBe('button')
    expect(byName(extracted, 'arzt_sig').type).toBe('signature')

    // Text widgets must not keep an opaque fill that covers underlying PDF text.
    const doc = await PDFDocument.load(writtenBuf)
    const tf = doc.getForm().getTextField('patient_name')
    const widget = tf.acroField.getWidgets()[0]
    expect(widget?.getBorderStyle()?.getWidth() ?? 0).toBe(0)
    const mk = widget?.dict.lookup(PDFName.of('MK'))
    expect(mk).toBeInstanceOf(PDFDict)
    expect((mk as PDFDict).has(PDFName.of('BG'))).toBe(false)
  })

  it('erneutes Speichern behält gefüllte Werte (Fill-Roundtrip)', async () => {
    const source = await blankPdf()
    const initial: FormField[] = [
      field({
        id: 't1',
        name: 'notiz',
        type: 'text',
        pageIndex: 0,
        rect: { x: 50, y: 750, width: 300, height: 20 },
        value: '',
      }),
      field({
        id: 'c1',
        name: 'flag',
        type: 'checkbox',
        pageIndex: 0,
        rect: { x: 50, y: 720, width: 14, height: 14 },
        checked: false,
      }),
    ]

    let bytes = await writeFields(source, initial)
    let buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    let fields = await extractFields(buf)

    fields = fields.map((f) => {
      if (f.name === 'notiz') return { ...f, value: 'Ambulant 12:30' }
      if (f.name === 'flag') return { ...f, checked: true }
      return f
    })

    bytes = await writeDocument(buf, fields, [])
    buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    const again = await extractFields(buf)

    expect(byName(again, 'notiz').value).toBe('Ambulant 12:30')
    expect(byName(again, 'flag').checked).toBe(true)
  })

  it('evaluateCalculations SUM/AVG für T2med-artige Felder', () => {
    const fields: FormField[] = [
      field({
        id: 'a',
        name: 'betrag_a',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        value: '10',
      }),
      field({
        id: 'b',
        name: 'betrag_b',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        value: '30',
      }),
      field({
        id: 's',
        name: 'summe',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        calculateFrom: ['betrag_a', 'betrag_b'],
        calculateOp: 'SUM',
      }),
      field({
        id: 'avg',
        name: 'schnitt',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        calculateFrom: ['betrag_a', 'betrag_b'],
        calculateOp: 'AVG',
      }),
    ]

    const out = evaluateCalculations(fields)
    expect(byName(out, 'summe').value).toBe('40')
    expect(byName(out, 'schnitt').value).toBe('20')
  })

  it('resetFormValues leert Eingaben, lässt Read-only und Buttons und rechnet neu', () => {
    const fields: FormField[] = [
      field({
        id: 'a',
        name: 'betrag_a',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        value: '10',
      }),
      field({
        id: 'lock',
        name: 'hinweis',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        value: 'bleibt',
        readOnly: true,
      }),
      field({
        id: 'c',
        name: 'flag',
        type: 'checkbox',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        checked: true,
      }),
      field({
        id: 's',
        name: 'summe',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        value: '10',
        calculateFrom: ['betrag_a'],
        calculateOp: 'SUM',
      }),
      field({
        id: 'b',
        name: 'btn_print',
        type: 'button',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        buttonLabel: 'Druck',
        buttonAction: 'print',
      }),
    ]
    const out = resetFormValues(fields)
    expect(byName(out, 'betrag_a').value).toBe('')
    expect(byName(out, 'hinweis').value).toBe('bleibt')
    expect(byName(out, 'flag').checked).toBe(false)
    expect(byName(out, 'summe').value).toBe('0')
    expect(byName(out, 'btn_print').buttonAction).toBe('print')
    expect(byName(out, 'btn_print').buttonLabel).toBe('Druck')
  })

  it('Button-Aktionen bleiben als PDF-Aktion und App-Kennung erhalten', async () => {
    const source = await blankPdf()
    const placed: FormField[] = [
      field({
        id: 'p',
        name: 'btn_print',
        type: 'button',
        pageIndex: 0,
        rect: { x: 72, y: 700, width: 80, height: 22 },
        buttonLabel: 'Druck',
        buttonAction: 'print',
      }),
      field({
        id: 'r',
        name: 'btn_reset',
        type: 'button',
        pageIndex: 0,
        rect: { x: 72, y: 660, width: 80, height: 22 },
        buttonLabel: 'Reset',
        buttonAction: 'reset',
      }),
      field({
        id: 'c',
        name: 'btn_calc',
        type: 'button',
        pageIndex: 0,
        rect: { x: 72, y: 620, width: 80, height: 22 },
        buttonLabel: 'Rechnen',
        buttonAction: 'calculate',
      }),
      field({
        id: 's',
        name: 'btn_save',
        type: 'button',
        pageIndex: 0,
        rect: { x: 72, y: 580, width: 80, height: 22 },
        buttonLabel: 'Speichern',
        buttonAction: 'save',
      }),
    ]
    const written = await writeFields(source, placed)
    const buf = written.buffer.slice(
      written.byteOffset,
      written.byteOffset + written.byteLength,
    ) as ArrayBuffer
    const extracted = await extractFields(buf)
    expect(byName(extracted, 'btn_print').buttonAction).toBe('print')
    expect(byName(extracted, 'btn_reset').buttonAction).toBe('reset')
    expect(byName(extracted, 'btn_calc').buttonAction).toBe('calculate')
    expect(byName(extracted, 'btn_save').buttonAction).toBe('save')

    const doc = await PDFDocument.load(buf)
    const widget = doc.getForm().getButton('btn_print').acroField.getWidgets()[0]
    const action = widget?.dict.lookup(PDFName.of('A'))
    expect(action).toBeInstanceOf(PDFDict)
    const kind = (action as PDFDict).lookup(PDFName.of('S'))
    expect(kind).toBeInstanceOf(PDFName)
    expect((kind as PDFName).decodeText()).toBe('Named')
    const name = (action as PDFDict).lookup(PDFName.of('N'))
    expect((name as PDFName).decodeText()).toBe('Print')
  })

  it('FDF/XFDF Export und Parse', () => {
    const fields: FormField[] = [
      field({
        id: 't1',
        name: 'name',
        type: 'text',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        value: 'Test (Praxis)',
      }),
      field({
        id: 'c1',
        name: 'ok',
        type: 'checkbox',
        pageIndex: 0,
        rect: { x: 0, y: 0, width: 10, height: 10 },
        checked: true,
        exportValue: 'Yes',
      }),
    ]

    const fdf = fieldsToFdf(fields, 'formular.pdf')
    const xfdf = fieldsToXfdf(fields, 'formular.pdf')
    expect(fdf).toContain('/T (name)')
    expect(fdf).toContain('Test \\(Praxis\\)')
    expect(parseFieldValues(fdf).name).toBe('Test (Praxis)')
    expect(parseFieldValues(fdf).ok).toBe('Yes')
    expect(parseFieldValues(xfdf).name).toBe('Test (Praxis)')
    expect(parseFieldValues(xfdf).ok).toBe('Yes')
  })
})
