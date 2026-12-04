import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { DEFAULT_FIELD, type FormField } from '../../shared/types'
import { writeDocument } from './formIo'
import { toArrayBuffer } from './testPdf'

function field(
  partial: Partial<FormField> & Pick<FormField, 'id' | 'name' | 'type' | 'pageIndex' | 'rect'>,
): FormField {
  return { ...DEFAULT_FIELD, ...partial }
}

/** Create an in-memory sample PDF + fields to exercise fill/edit modes. */
export async function createFillDemo(): Promise<{
  data: ArrayBuffer
  fields: FormField[]
  name: string
}> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  page.drawText('AcroForm PDF — Befüllen-Demo', {
    x: 72,
    y: 780,
    size: 16,
    font: bold,
    color: rgb(0.1, 0.1, 0.12),
  })
  page.drawText('Übe Tags setzen (Bearbeiten) und Werte eintragen (Befüllen).', {
    x: 72,
    y: 758,
    size: 11,
    font,
    color: rgb(0.35, 0.35, 0.38),
  })

  const labels: [string, number][] = [
    ['Patientenname', 700],
    ['Versicherung', 660],
    ['Einwilligung', 620],
    ['Geschlecht', 580],
    ['Betrag A / Betrag B / Summe', 520],
    ['Arzt-Signatur', 440],
  ]
  for (const [text, y] of labels) {
    page.drawText(text, {
      x: 72,
      y,
      size: 10,
      font,
      color: rgb(0.25, 0.25, 0.28),
    })
  }

  const blank = toArrayBuffer(await doc.save())
  const fields: FormField[] = [
    field({
      id: 'demo_name',
      name: 'patient_name',
      type: 'text',
      pageIndex: 0,
      rect: { x: 72, y: 672, width: 260, height: 22 },
      tooltip: 'Vollständiger Name',
      tabOrder: 1,
      value: '',
    }),
    field({
      id: 'demo_ins',
      name: 'versicherung',
      type: 'dropdown',
      pageIndex: 0,
      rect: { x: 72, y: 632, width: 200, height: 22 },
      options: ['GKV', 'PKV', 'Selbstzahler'],
      tabOrder: 2,
      value: '',
    }),
    field({
      id: 'demo_ok',
      name: 'einwilligung',
      type: 'checkbox',
      pageIndex: 0,
      rect: { x: 72, y: 598, width: 16, height: 16 },
      exportValue: 'Yes',
      tabOrder: 3,
      checked: false,
    }),
    field({
      id: 'demo_m',
      name: 'geschlecht_m',
      type: 'radio',
      pageIndex: 0,
      rect: { x: 72, y: 558, width: 16, height: 16 },
      radioGroup: 'geschlecht',
      exportValue: 'm',
      tabOrder: 4,
      checked: false,
    }),
    field({
      id: 'demo_w',
      name: 'geschlecht_w',
      type: 'radio',
      pageIndex: 0,
      rect: { x: 100, y: 558, width: 16, height: 16 },
      radioGroup: 'geschlecht',
      exportValue: 'w',
      tabOrder: 5,
      checked: false,
    }),
    field({
      id: 'demo_a',
      name: 'betrag_a',
      type: 'text',
      pageIndex: 0,
      rect: { x: 72, y: 488, width: 80, height: 22 },
      format: 'number',
      value: '10',
      tabOrder: 6,
    }),
    field({
      id: 'demo_b',
      name: 'betrag_b',
      type: 'text',
      pageIndex: 0,
      rect: { x: 164, y: 488, width: 80, height: 22 },
      format: 'number',
      value: '30',
      tabOrder: 7,
    }),
    field({
      id: 'demo_sum',
      name: 'summe',
      type: 'text',
      pageIndex: 0,
      rect: { x: 256, y: 488, width: 80, height: 22 },
      format: 'number',
      calculateFrom: ['betrag_a', 'betrag_b'],
      calculateOp: 'SUM',
      value: '40',
      readOnly: true,
      tabOrder: 8,
    }),
    field({
      id: 'demo_sig',
      name: 'arzt_sig',
      type: 'signature',
      pageIndex: 0,
      rect: { x: 72, y: 400, width: 220, height: 36 },
      tabOrder: 9,
      value: '',
    }),
  ]

  const written = await writeDocument(blank, fields, [])
  return {
    data: toArrayBuffer(written),
    fields,
    name: 'Befuellen-Demo.pdf',
  }
}
