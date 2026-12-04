import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFArray,
  PDFDict,
  StandardFonts,
  rgb,
  type PDFFont,
} from 'pdf-lib'
import {
  createFieldId,
  type Annotation,
  type CalculateOp,
  type FormField,
  type PageSize,
  type TextAlign,
} from '../../shared/types'

const FONT_MAP: Record<string, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  'Helvetica-Bold': StandardFonts.HelveticaBold,
  Times: StandardFonts.TimesRoman,
  'Times-Bold': StandardFonts.TimesRomanBold,
  Courier: StandardFonts.Courier,
  'Courier-Bold': StandardFonts.CourierBold,
}

function alignToQuadding(align: TextAlign): number {
  if (align === 'center') return 1
  if (align === 'right') return 2
  return 0
}

function quaddingToAlign(q: number | undefined): TextAlign {
  if (q === 1) return 'center'
  if (q === 2) return 'right'
  return 'left'
}

function asNum(obj: unknown): number {
  return (obj as { asNumber: () => number }).asNumber()
}

function widgetRect(widget: PDFDict): { x: number; y: number; width: number; height: number } | null {
  const rect = widget.lookup(PDFName.of('Rect'))
  if (!(rect instanceof PDFArray) || rect.size() < 4) return null
  const x1 = asNum(rect.get(0))
  const y1 = asNum(rect.get(1))
  const x2 = asNum(rect.get(2))
  const y2 = asNum(rect.get(3))
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}

function pageIndexForRef(
  doc: PDFDocument,
  widget: PDFDict,
): number {
  try {
    const pageRef = widget.get(PDFName.of('P'))
    if (!pageRef) return 0
    const pages = doc.getPages()
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].ref === pageRef) return i
    }
  } catch {
    /* ignore */
  }
  return 0
}

function readCalculate(fieldDict: PDFDict): {
  calculateFrom: string[]
  calculateOp: CalculateOp | null
  calculateScript: string | null
} {
  try {
    const aa = fieldDict.lookup(PDFName.of('AA'))
    if (!(aa instanceof PDFDict)) {
      return { calculateFrom: [], calculateOp: null, calculateScript: null }
    }
    const c = aa.lookup(PDFName.of('C'))
    if (!(c instanceof PDFDict)) {
      return { calculateFrom: [], calculateOp: null, calculateScript: null }
    }
    const js = c.lookup(PDFName.of('JS'))
    let script = ''
    if (js instanceof PDFString) script = js.decodeText()
    else if (js && typeof (js as unknown as { decodeText?: () => string }).decodeText === 'function') {
      script = (js as unknown as { decodeText: () => string }).decodeText()
    }
    if (!script) {
      return { calculateFrom: [], calculateOp: null, calculateScript: null }
    }
    const simple = /AFSimple_Calculate\s*\(\s*"?(SUM|AVG|PRD|MIN|MAX|SUB)"?\s*,\s*new Array\(([^)]*)\)\s*\)/i.exec(
      script,
    )
    if (simple) {
      const op = simple[1].toUpperCase() as CalculateOp
      const fields = [...simple[2].matchAll(/"([^"]+)"/g)].map((m) => m[1])
      return { calculateFrom: fields, calculateOp: op, calculateScript: null }
    }
    return { calculateFrom: [], calculateOp: null, calculateScript: script }
  } catch {
    return { calculateFrom: [], calculateOp: null, calculateScript: null }
  }
}

function setCalculateAction(
  doc: PDFDocument,
  fieldDict: PDFDict,
  op: CalculateOp,
  fieldNames: string[],
): void {
  const arr = fieldNames.map((n) => `"${n}"`).join(',')
  const script = `AFSimple_Calculate("${op}", new Array(${arr}));`
  const context = doc.context
  const jsAction = context.obj({
    S: 'JavaScript',
    JS: PDFString.of(script),
  })
  const aa = context.obj({ C: jsAction })
  fieldDict.set(PDFName.of('AA'), aa)
}

export async function getPageSizes(bytes: ArrayBuffer): Promise<PageSize[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  return doc.getPages().map((p) => {
    const { width, height } = p.getSize()
    return { width, height }
  })
}

export async function extractFields(bytes: ArrayBuffer): Promise<FormField[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const form = doc.getForm()
  const fields: FormField[] = []

  for (const field of form.getFields()) {
    const name = field.getName()
    const acro = field.acroField
    const widgets = acro.getWidgets()
    const dict = acro.dict
    const calc = readCalculate(dict)

    const ctor = field.constructor.name

    if (ctor === 'PDFTextField') {
      const tf = field as ReturnType<typeof form.getTextField>
      const multiline = tf.isMultiline()
      let value = ''
      try {
        value = tf.getText() ?? ''
      } catch {
        value = ''
      }
      for (const w of widgets) {
        const rect = widgetRect(w.dict)
        if (!rect) continue
        const da = w.getDefaultAppearance() ?? ''
        const sizeMatch = /\/(?:Helv|HeBo|Times|TiBo|Cour|CoBo)\s+(\d+(?:\.\d+)?)/.exec(da)
        const fontSize = sizeMatch ? Number(sizeMatch[1]) : 11
        fields.push({
          id: createFieldId(),
          name,
          type: 'text',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          fontSize,
          fontFamily: 'Helvetica',
          align: quaddingToAlign(undefined),
          multiline,
          options: [],
          radioGroup: '',
          exportValue: '',
          value,
          checked: false,
          calculateFrom: calc.calculateFrom,
          calculateOp: calc.calculateOp,
          calculateScript: calc.calculateScript,
        })
      }
    } else if (ctor === 'PDFDropdown') {
      const dd = field as ReturnType<typeof form.getDropdown>
      const options = dd.getOptions()
      let value = ''
      try {
        value = dd.getSelected()?.[0] ?? ''
      } catch {
        value = ''
      }
      for (const w of widgets) {
        const rect = widgetRect(w.dict)
        if (!rect) continue
        fields.push({
          id: createFieldId(),
          name,
          type: 'dropdown',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          fontSize: 11,
          fontFamily: 'Helvetica',
          align: 'left',
          multiline: false,
          options,
          radioGroup: '',
          exportValue: '',
          value,
          checked: false,
          calculateFrom: [],
          calculateOp: null,
          calculateScript: null,
        })
      }
    } else if (ctor === 'PDFCheckBox') {
      const cb = field as ReturnType<typeof form.getCheckBox>
      let checked = false
      try {
        checked = cb.isChecked()
      } catch {
        checked = false
      }
      for (const w of widgets) {
        const rect = widgetRect(w.dict)
        if (!rect) continue
        fields.push({
          id: createFieldId(),
          name,
          type: 'checkbox',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          fontSize: 11,
          fontFamily: 'Helvetica',
          align: 'left',
          multiline: false,
          options: [],
          radioGroup: '',
          exportValue: 'Yes',
          value: '',
          checked,
          calculateFrom: [],
          calculateOp: null,
          calculateScript: null,
        })
      }
    } else if (ctor === 'PDFRadioGroup') {
      const rg = field as ReturnType<typeof form.getRadioGroup>
      const options = rg.getOptions()
      let selected = ''
      try {
        selected = rg.getSelected() ?? ''
      } catch {
        selected = ''
      }
      widgets.forEach((w, idx) => {
        const rect = widgetRect(w.dict)
        if (!rect) return
        const exportValue = options[idx] ?? `Opt${idx + 1}`
        fields.push({
          id: createFieldId(),
          name: `${name}_${exportValue}`,
          type: 'radio',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          fontSize: 11,
          fontFamily: 'Helvetica',
          align: 'left',
          multiline: false,
          options: [],
          radioGroup: name,
          exportValue,
          value: '',
          checked: selected === exportValue,
          calculateFrom: [],
          calculateOp: null,
          calculateScript: null,
        })
      })
    } else if (ctor === 'PDFSignature') {
      for (const w of widgets) {
        const rect = widgetRect(w.dict)
        if (!rect) continue
        fields.push({
          id: createFieldId(),
          name,
          type: 'signature',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          fontSize: 11,
          fontFamily: 'Helvetica',
          align: 'left',
          multiline: false,
          options: [],
          radioGroup: '',
          exportValue: '',
          value: '',
          checked: false,
          calculateFrom: [],
          calculateOp: null,
          calculateScript: null,
        })
      }
    }
  }

  return fields
}

async function embedFont(doc: PDFDocument, family: string): Promise<PDFFont> {
  const std = FONT_MAP[family] ?? StandardFonts.Helvetica
  return doc.embedFont(std)
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return { r: 1, g: 0.92, b: 0.2 }
  const n = Number.parseInt(m[1], 16)
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
}

export async function writeDocument(
  sourceBytes: ArrayBuffer,
  fields: FormField[],
  annotations: Annotation[] = [],
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true })
  const form = doc.getForm()

  for (const existing of [...form.getFields()]) {
    form.removeField(existing)
  }

  const pages = doc.getPages()
  const fontCache = new Map<string, PDFFont>()
  const getFont = async (family: string) => {
    const key = family || 'Helvetica'
    let f = fontCache.get(key)
    if (!f) {
      f = await embedFont(doc, key)
      fontCache.set(key, f)
    }
    return f
  }

  // Draw annotations under form widgets
  for (const ann of annotations) {
    const page = pages[ann.pageIndex]
    if (!page) continue
    const { r, g, b } = hexToRgb(ann.color || '#ffe066')
    if (ann.type === 'highlight') {
      page.drawRectangle({
        x: ann.rect.x,
        y: ann.rect.y,
        width: ann.rect.width,
        height: ann.rect.height,
        color: rgb(r, g, b),
        opacity: 0.38,
        borderWidth: 0,
      })
    } else {
      page.drawRectangle({
        x: ann.rect.x,
        y: ann.rect.y,
        width: Math.max(ann.rect.width, 120),
        height: Math.max(ann.rect.height, 40),
        color: rgb(1, 0.98, 0.82),
        borderColor: rgb(0.85, 0.7, 0.2),
        borderWidth: 1,
        opacity: 0.95,
      })
      if (ann.text) {
        const font = await getFont('Helvetica')
        page.drawText(ann.text.slice(0, 240), {
          x: ann.rect.x + 4,
          y: ann.rect.y + Math.max(ann.rect.height, 40) - 14,
          size: 9,
          font,
          color: rgb(0.2, 0.2, 0.2),
          maxWidth: Math.max(ann.rect.width, 120) - 8,
          lineHeight: 11,
        })
      }
    }
  }

  const radios = new Map<string, FormField[]>()
  const others: FormField[] = []
  const seenNames = new Set<string>()
  for (const f of fields) {
    if (f.type === 'radio') {
      const key = f.radioGroup || f.name
      const list = radios.get(key) ?? []
      list.push(f)
      radios.set(key, list)
    } else {
      // AcroForm field names must be unique — keep the first occurrence.
      if (seenNames.has(f.name)) continue
      seenNames.add(f.name)
      others.push(f)
    }
  }

  for (const f of others) {
    const page = pages[f.pageIndex]
    if (!page) continue
    const { x, y, width, height } = f.rect
    const font = await getFont(f.fontFamily)

    if (f.type === 'text') {
      const tf = form.createTextField(f.name)
      if (f.multiline) tf.enableMultiline()
      tf.addToPage(page, {
        x,
        y,
        width,
        height,
        textColor: rgb(0.1, 0.1, 0.12),
        backgroundColor: rgb(1, 1, 1),
        borderColor: rgb(0.55, 0.58, 0.62),
        borderWidth: 1,
        font,
      })
      try {
        tf.setFontSize(f.fontSize)
      } catch {
        /* ignore */
      }
      try {
        tf.acroField.dict.set(PDFName.of('Q'), doc.context.obj(alignToQuadding(f.align)))
      } catch {
        /* ignore */
      }
      if (f.value) {
        try {
          tf.setText(f.value)
        } catch {
          /* ignore */
        }
      }
      if (f.calculateOp && f.calculateFrom.length > 0) {
        setCalculateAction(doc, tf.acroField.dict, f.calculateOp, f.calculateFrom)
      } else if (f.calculateScript) {
        const jsAction = doc.context.obj({
          S: 'JavaScript',
          JS: PDFString.of(f.calculateScript),
        })
        tf.acroField.dict.set(PDFName.of('AA'), doc.context.obj({ C: jsAction }))
      }
    } else if (f.type === 'dropdown') {
      const dd = form.createDropdown(f.name)
      if (f.options.length) dd.setOptions(f.options)
      dd.addToPage(page, {
        x,
        y,
        width,
        height,
        textColor: rgb(0.1, 0.1, 0.12),
        backgroundColor: rgb(1, 1, 1),
        borderColor: rgb(0.55, 0.58, 0.62),
        borderWidth: 1,
        font,
      })
      try {
        dd.setFontSize(f.fontSize)
      } catch {
        /* ignore */
      }
      if (f.value && f.options.includes(f.value)) {
        try {
          dd.select(f.value)
        } catch {
          /* ignore */
        }
      }
    } else if (f.type === 'checkbox') {
      const cb = form.createCheckBox(f.name)
      cb.addToPage(page, {
        x,
        y,
        width,
        height,
        borderWidth: 1,
        borderColor: rgb(0.55, 0.58, 0.62),
        backgroundColor: rgb(1, 1, 1),
      })
      if (f.checked) {
        try {
          cb.check()
        } catch {
          /* ignore */
        }
      }
    } else if (f.type === 'signature') {
      const context = doc.context
      const dict = context.obj({
        FT: 'Sig',
        T: PDFString.of(f.name),
        Type: 'Annot',
        Subtype: 'Widget',
        F: 4,
        P: page.ref,
        Rect: [x, y, x + width, y + height],
        MK: {
          BC: [0.55, 0.58, 0.62],
          BG: [0.98, 0.98, 0.99],
        },
      })
      const ref = context.register(dict)
      page.node.addAnnot(ref)
      form.acroForm.addField(ref)
    }
  }

  for (const [groupName, groupFields] of radios) {
    const rg = form.createRadioGroup(groupName)
    for (const f of groupFields) {
      const page = pages[f.pageIndex]
      if (!page) continue
      const exportVal = f.exportValue || f.name
      rg.addOptionToPage(exportVal, page, {
        x: f.rect.x,
        y: f.rect.y,
        width: f.rect.width,
        height: f.rect.height,
        borderWidth: 1,
        borderColor: rgb(0.55, 0.58, 0.62),
        backgroundColor: rgb(1, 1, 1),
      })
    }
    const selected = groupFields.find((f) => f.checked)
    if (selected) {
      try {
        rg.select(selected.exportValue || selected.name)
      } catch {
        /* ignore */
      }
    }
  }

  try {
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), doc.context.obj(true))
  } catch {
    /* ignore */
  }

  return doc.save({ updateFieldAppearances: true })
}

/** @deprecated Use writeDocument */
export async function writeFields(
  sourceBytes: ArrayBuffer,
  fields: FormField[],
): Promise<Uint8Array> {
  return writeDocument(sourceBytes, fields, [])
}
