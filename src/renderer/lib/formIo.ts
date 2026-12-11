import {
  PDFDocument,
  PDFName,
  PDFString,
  PDFArray,
  PDFDict,
  PDFTextField,
  PDFDropdown,
  PDFOptionList,
  PDFCheckBox,
  PDFRadioGroup,
  PDFButton,
  PDFSignature,
  StandardFonts,
  rgb,
  degrees,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib'
import {
  createFieldId,
  DEFAULT_FIELD,
  type Annotation,
  type ButtonAction,
  type CalculateOp,
  type DocumentMeta,
  type FormField,
  type PageSize,
  type TextAlign,
} from '../../shared/types'
import {
  arrowHeadPoints,
  noteStyleOf,
  stampDisplayLabel,
  withAnnotationDefaults,
} from './annotationUtils'
import { applyChrome } from './documentOps'
import { normalizeFieldsForPdf } from './t2Mapping'
import { normalizeTextStyle, resolveStandardFont } from './textStyle'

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

function asNum(obj: unknown): number | null {
  if (obj && typeof (obj as { asNumber?: () => number }).asNumber === 'function') {
    try {
      return (obj as { asNumber: () => number }).asNumber()
    } catch {
      return null
    }
  }
  return null
}

function widgetRect(widget: PDFDict): {
  x: number
  y: number
  width: number
  height: number
} | null {
  const rect = widget.lookup(PDFName.of('Rect'))
  if (!(rect instanceof PDFArray) || rect.size() < 4) return null
  const x1 = asNum(rect.get(0))
  const y1 = asNum(rect.get(1))
  const x2 = asNum(rect.get(2))
  const y2 = asNum(rect.get(3))
  if (x1 == null || y1 == null || x2 == null || y2 == null) return null
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}

function pageIndexForRef(doc: PDFDocument, widget: PDFDict): number {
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
    else if (
      js &&
      typeof (js as unknown as { decodeText?: () => string }).decodeText === 'function'
    ) {
      script = (js as unknown as { decodeText: () => string }).decodeText()
    }
    if (!script) return { calculateFrom: [], calculateOp: null, calculateScript: null }
    const simple =
      /AFSimple_Calculate\s*\(\s*"?(SUM|AVG|PRD|MIN|MAX|SUB)"?\s*,\s*new Array\(([^)]*)\)\s*\)/i.exec(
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
  const jsAction = doc.context.obj({
    S: 'JavaScript',
    JS: PDFString.of(script),
  })
  fieldDict.set(PDFName.of('AA'), doc.context.obj({ C: jsAction }))
}

const BUTTON_ACTIONS: ButtonAction[] = ['none', 'print', 'save', 'reset', 'calculate']

function pdfText(obj: unknown): string {
  if (!obj) return ''
  const decode = (obj as { decodeText?: () => string }).decodeText
  if (typeof decode !== 'function') return ''
  try {
    return decode.call(obj)
  } catch {
    return ''
  }
}

function asButtonAction(raw: string): ButtonAction | null {
  return (BUTTON_ACTIONS as string[]).includes(raw) ? (raw as ButtonAction) : null
}

/** Acrobat named/JS/reset actions we know how to mirror in fill mode. */
function parsePdfButtonAction(obj: unknown): ButtonAction | null {
  if (!(obj instanceof PDFDict)) return null
  const kind = pdfText(obj.lookup(PDFName.of('S')))
  if (kind === 'Named') return pdfText(obj.lookup(PDFName.of('N'))) === 'Print' ? 'print' : null
  if (kind === 'ResetForm') return 'reset'
  if (kind === 'JavaScript') {
    const js = pdfText(obj.lookup(PDFName.of('JS'))).toLowerCase()
    if (js.includes('calculatenow')) return 'calculate'
    if (js.includes('save')) return 'save'
    if (js.includes('print')) return 'print'
    return null
  }
  return null
}

function readButtonAction(fieldDict: PDFDict, widgetDicts: PDFDict[]): ButtonAction {
  const dicts = [...widgetDicts, fieldDict]
  for (const dict of dicts) {
    const tagged = asButtonAction(pdfText(dict.lookup(PDFName.of('AFBtnAct'))))
    if (tagged) return tagged
  }
  for (const dict of dicts) {
    const parsed = parsePdfButtonAction(dict.lookup(PDFName.of('A')))
    if (parsed) return parsed
  }
  return 'none'
}

function makeButtonAction(doc: PDFDocument, action: Exclude<ButtonAction, 'none'>) {
  if (action === 'print') return doc.context.obj({ Type: 'Action', S: 'Named', N: 'Print' })
  if (action === 'reset') return doc.context.obj({ Type: 'Action', S: 'ResetForm' })
  if (action === 'calculate') {
    return doc.context.obj({
      Type: 'Action',
      S: 'JavaScript',
      JS: PDFString.of('this.calculateNow();'),
    })
  }
  // No standard silent-save action. Acrobat usually blocks this outside a privileged context.
  return doc.context.obj({
    Type: 'Action',
    S: 'JavaScript',
    JS: PDFString.of('try{app.execMenuItem("Save");}catch(e){}'),
  })
}

function applyButtonAction(doc: PDFDocument, btn: PDFButton, action: ButtonAction | undefined): void {
  const act = action && action !== 'none' ? action : 'none'
  const widgets = btn.acroField.getWidgets().map((w) => w.dict)
  const actionHosts = widgets.length ? widgets : [btn.acroField.dict]
  const tagged = new Set<PDFDict>([btn.acroField.dict, ...actionHosts])
  for (const dict of tagged) {
    if (act === 'none') dict.delete(PDFName.of('AFBtnAct'))
    else dict.set(PDFName.of('AFBtnAct'), PDFString.of(act))
  }
  for (const dict of actionHosts) {
    if (act === 'none') dict.delete(PDFName.of('A'))
    else dict.set(PDFName.of('A'), makeButtonAction(doc, act))
  }
}

function baseField(
  partial: Partial<FormField> &
    Pick<FormField, 'id' | 'name' | 'type' | 'pageIndex' | 'rect'>,
): FormField {
  return { ...DEFAULT_FIELD, ...partial }
}

/** Remove opaque fill/border so underlying PDF text stays visible. */
function makeWidgetTransparent(acro: {
  getWidgets: () => { dict: PDFDict }[]
}): void {
  for (const widget of acro.getWidgets()) {
    try {
      const bs = widget.dict.lookup(PDFName.of('BS'))
      if (bs instanceof PDFDict) {
        bs.set(PDFName.of('W'), bs.context.obj(0))
      }
    } catch {
      /* ignore */
    }
    try {
      const mk = widget.dict.lookup(PDFName.of('MK'))
      if (mk instanceof PDFDict) {
        mk.delete(PDFName.of('BG'))
        mk.delete(PDFName.of('BC'))
      }
    } catch {
      /* ignore */
    }
  }
}

/** Parse `/DA` like `/Helv 11 Tf 0 g` or `0.1 0.1 0.12 rg\n/Helvetica 11 Tf`. */
function parseDefaultAppearance(da: string): Partial<
  Pick<FormField, 'fontFamily' | 'fontSize' | 'fontBold' | 'fontItalic'>
> {
  const named = /\/([A-Za-z]+)(?:[-_]([A-Za-z0-9]+))?\s+([\d.]+)\s+Tf/.exec(da)
  const bare = named ? null : /([\d.]+)\s+Tf/.exec(da)
  if (!named && !bare) return {}
  const base = (named?.[1] || 'Helv').toLowerCase()
  const suffix = (named?.[2] || '').toLowerCase()
  let fontFamily = 'Helvetica'
  if (base.startsWith('ti') || base.includes('times')) fontFamily = 'Times'
  else if (base.startsWith('cour')) fontFamily = 'Courier'
  const bold = suffix.includes('bold') || base.includes('bold')
  const italic =
    suffix.includes('oblique') ||
    suffix.includes('italic') ||
    base.includes('oblique') ||
    base.includes('italic')
  const fontSize = Number.parseFloat((named?.[3] || bare?.[1] || '') as string)
  // PDF “0 Tf” means auto-size — leave unset so caller can derive from widget height.
  return {
    fontFamily,
    fontBold: bold,
    fontItalic: italic,
    ...(Number.isFinite(fontSize) && fontSize > 0 ? { fontSize } : {}),
  }
}

function readFieldMeta(field: {
  isRequired?: () => boolean
  isReadOnly?: () => boolean
  acroField: { dict: PDFDict }
}): Pick<
  FormField,
  | 'required'
  | 'readOnly'
  | 'tooltip'
  | 'placeholder'
  | 'fontFamily'
  | 'fontSize'
  | 'fontBold'
  | 'fontItalic'
> {
  let required = false
  let readOnly = false
  let tooltip = ''
  let placeholder = ''
  let fontFamily = DEFAULT_FIELD.fontFamily
  let fontSize = DEFAULT_FIELD.fontSize
  let fontBold = DEFAULT_FIELD.fontBold
  let fontItalic = DEFAULT_FIELD.fontItalic
  try {
    required = field.isRequired?.() ?? false
  } catch {
    required = false
  }
  try {
    readOnly = field.isReadOnly?.() ?? false
  } catch {
    readOnly = false
  }
  try {
    const tu = field.acroField.dict.lookup(PDFName.of('TU'))
    if (tu instanceof PDFString) tooltip = tu.decodeText()
    else if (
      tu &&
      typeof (tu as unknown as { decodeText?: () => string }).decodeText ===
        'function'
    ) {
      tooltip = (tu as unknown as { decodeText: () => string }).decodeText()
    }
  } catch {
    tooltip = ''
  }
  if (tooltip.startsWith('${') && tooltip.endsWith('}')) {
    placeholder = tooltip
    tooltip = ''
  }
  try {
    const daObj = field.acroField.dict.lookup(PDFName.of('DA'))
    let da = ''
    if (daObj instanceof PDFString) da = daObj.decodeText()
    else if (
      daObj &&
      typeof (daObj as unknown as { decodeText?: () => string }).decodeText ===
        'function'
    ) {
      da = (daObj as unknown as { decodeText: () => string }).decodeText()
    }
    if (da) {
      const parsed = parseDefaultAppearance(da)
      if (parsed.fontFamily) fontFamily = parsed.fontFamily
      if (parsed.fontSize) fontSize = parsed.fontSize
      if (parsed.fontBold != null) fontBold = parsed.fontBold
      if (parsed.fontItalic != null) fontItalic = parsed.fontItalic
    }
  } catch {
    /* ignore */
  }
  return {
    required,
    readOnly,
    tooltip,
    placeholder,
    fontFamily,
    fontSize,
    fontBold,
    fontItalic,
  }
}

function applyUserString(dict: PDFDict, field: FormField): void {
  const tu = field.placeholder?.trim() || field.tooltip
  if (!tu) return
  try {
    dict.set(PDFName.of('TU'), PDFString.of(tu))
  } catch {
    /* ignore */
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return { r: 1, g: 0.92, b: 0.2 }
  const n = Number.parseInt(m[1], 16)
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }
}

/**
 * Word / LibreOffice AcroForm text widgets often omit `/AP /N`.
 * pdf-lib's `removeField` calls `getNormalAppearance()` and throws
 * `Unexpected N type: undefined` — invent a tiny empty appearance so removal works.
 */
function ensureWidgetNormalAppearance(
  doc: PDFDocument,
  widget: { dict: PDFDict },
): void {
  try {
    const existing = widget.dict.lookup(PDFName.of('AP'))
    const ap: PDFDict =
      existing instanceof PDFDict ? existing : doc.context.obj({})
    if (!(existing instanceof PDFDict)) {
      widget.dict.set(PDFName.of('AP'), ap)
    }
    const n = ap.get(PDFName.of('N'))
    if (n) return
    const stream = doc.context.stream(new Uint8Array(), {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 0, 0],
    })
    ap.set(PDFName.of('N'), doc.context.register(stream))
  } catch {
    /* ignore */
  }
}

/** Strip every AcroForm field, tolerating widgets without appearance streams. */
function removeAllFields(doc: PDFDocument): void {
  const form = doc.getForm()
  for (const existing of [...form.getFields()]) {
    try {
      for (const w of existing.acroField.getWidgets()) {
        ensureWidgetNormalAppearance(doc, w)
      }
      form.removeField(existing)
    } catch {
      try {
        const acro = existing.acroField
        const widgetRefs: ReturnType<typeof doc.context.getObjectRef>[] = []
        for (const w of acro.getWidgets()) {
          widgetRefs.push(doc.context.getObjectRef(w.dict) ?? existing.ref)
        }
        widgetRefs.push(existing.ref)
        for (const page of doc.getPages()) {
          for (const ref of widgetRefs) {
            if (ref) {
              try {
                page.node.removeAnnot(ref)
              } catch {
                /* ignore */
              }
            }
          }
        }
        form.acroForm.removeField(acro)
        doc.context.delete(existing.ref)
      } catch {
        /* last resort: leave orphan and continue */
      }
    }
  }
  // Guarantee a clean slate even if orphans remain in the object graph.
  try {
    form.acroForm.dict.set(PDFName.of('Fields'), doc.context.obj([]))
  } catch {
    /* ignore */
  }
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
  let tab = 0
  const seen = new Set<string>()

  for (const field of form.getFields()) {
    // One corrupt widget must not wipe the whole form on open.
    try {
      const name = field.getName()
      const acro = field.acroField
      const widgets = acro.getWidgets()
      const dict = acro.dict
      const calc = readCalculate(dict)
      tab += 1

      // Production minify mangles class names — never use constructor.name for type checks.
      if (field instanceof PDFTextField) {
      if (seen.has(name)) continue
      seen.add(name)
      const tf = field
      let value = ''
      try {
        value = tf.getText() ?? ''
      } catch {
        value = ''
      }
      const w = widgets[0]
      if (!w) continue
      const rect = widgetRect(w.dict)
      if (!rect) continue
      let multiline = false
      try {
        multiline = tf.isMultiline()
      } catch {
        multiline = false
      }
      fields.push(
        baseField({
          id: createFieldId(),
          name,
          type: 'text',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          multiline,
          value,
          tabOrder: tab,
          ...readFieldMeta(tf),
          calculateFrom: calc.calculateFrom,
          calculateOp: calc.calculateOp,
          calculateScript: calc.calculateScript,
        }),
      )
    } else if (field instanceof PDFDropdown) {
      if (seen.has(name)) continue
      seen.add(name)
      const dd = field
      let value = ''
      try {
        value = dd.getSelected()?.[0] ?? ''
      } catch {
        value = ''
      }
      const w = widgets[0]
      if (!w) continue
      const rect = widgetRect(w.dict)
      if (!rect) continue
      fields.push(
        baseField({
          id: createFieldId(),
          name,
          type: 'dropdown',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          options: dd.getOptions(),
          value,
          tabOrder: tab,
          ...readFieldMeta(dd),
        }),
      )
    } else if (field instanceof PDFOptionList) {
      if (seen.has(name)) continue
      seen.add(name)
      const ol = field
      let value = ''
      try {
        value = ol.getSelected()?.[0] ?? ''
      } catch {
        value = ''
      }
      const w = widgets[0]
      if (!w) continue
      const rect = widgetRect(w.dict)
      if (!rect) continue
      fields.push(
        baseField({
          id: createFieldId(),
          name,
          type: 'listbox',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          options: ol.getOptions(),
          value,
          tabOrder: tab,
          ...readFieldMeta(ol),
        }),
      )
    } else if (field instanceof PDFCheckBox) {
      if (seen.has(name)) continue
      seen.add(name)
      const cb = field
      let checked = false
      try {
        checked = cb.isChecked()
      } catch {
        checked = false
      }
      const w = widgets[0]
      if (!w) continue
      const rect = widgetRect(w.dict)
      if (!rect) continue
      fields.push(
        baseField({
          id: createFieldId(),
          name,
          type: 'checkbox',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          checked,
          tabOrder: tab,
          ...readFieldMeta(cb),
        }),
      )
    } else if (field instanceof PDFRadioGroup) {
      const rg = field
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
        fields.push(
          baseField({
            id: createFieldId(),
            name: `${name}_${exportValue}`,
            type: 'radio',
            pageIndex: pageIndexForRef(doc, w.dict),
            rect,
            radioGroup: name,
            exportValue,
            checked: selected === exportValue,
            tabOrder: tab,
          }),
        )
      })
    } else if (field instanceof PDFButton) {
      if (seen.has(name)) continue
      seen.add(name)
      const w = widgets[0]
      if (!w) continue
      const rect = widgetRect(w.dict)
      if (!rect) continue
      fields.push(
        baseField({
          id: createFieldId(),
          name,
          type: 'button',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          buttonLabel: name,
          buttonAction: readButtonAction(
            field.acroField.dict,
            widgets.map((widget) => widget.dict),
          ),
          tabOrder: tab,
        }),
      )
    } else if (field instanceof PDFSignature) {
      if (seen.has(name)) continue
      seen.add(name)
      const w = widgets[0]
      if (!w) continue
      const rect = widgetRect(w.dict)
      if (!rect) continue
      fields.push(
        baseField({
          id: createFieldId(),
          name,
          type: 'signature',
          pageIndex: pageIndexForRef(doc, w.dict),
          rect,
          tabOrder: tab,
        }),
      )
    }
    } catch (err) {
      console.warn('AcroForm-Feld übersprungen:', err)
    }
  }

  return fields
}

async function embedFont(
  doc: PDFDocument,
  family: string,
  bold = false,
  italic = false,
): Promise<PDFFont> {
  const style = normalizeTextStyle({ fontFamily: family, fontBold: bold, fontItalic: italic })
  const std =
    resolveStandardFont(style) ||
    FONT_MAP[family] ||
    StandardFonts.Helvetica
  return doc.embedFont(std)
}

function drawArrowPdf(
  page: PDFPage,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  color: ReturnType<typeof rgb>,
  head: 'triangle' | 'none',
): void {
  if (head === 'triangle') {
    const headLen = Math.max(8, thickness * 4)
    const { tip, left, right, shaftEnd } = arrowHeadPoints(x1, y1, x2, y2, headLen)
    page.drawLine({
      start: { x: x1, y: y1 },
      end: shaftEnd,
      thickness,
      color,
      lineCap: 0,
    })
    try {
      page.drawSvgPath(
        `M ${tip.x} ${tip.y} L ${left.x} ${left.y} L ${right.x} ${right.y} Z`,
        { color, borderWidth: 0 },
      )
    } catch {
      page.drawLine({ start: left, end: tip, thickness, color })
      page.drawLine({ start: right, end: tip, thickness, color })
    }
    return
  }
  page.drawLine({
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness,
    color,
    lineCap: 1,
  })
}

function drawPdfLabel(
  page: PDFPage,
  text: string,
  opts: Parameters<PDFPage['drawText']>[1],
): void {
  const raw = text.slice(0, 400)
  if (!raw.trim()) return
  try {
    page.drawText(raw, opts)
  } catch {
    const cleaned = raw.replace(/[^\n\r\t\u0020-\u00FF]/g, '?')
    if (!cleaned.trim()) return
    try {
      page.drawText(cleaned, opts)
    } catch {
      /* skip glyphs the standard font cannot encode */
    }
  }
}

/** Pin at the top-left of the note rect plus a cream callout with the comment. */
function drawFlagNote(page: PDFPage, ann: Annotation, font: PDFFont): void {
  const { r, g, b } = hexToRgb(ann.color || '#f76707')
  const color = rgb(r, g, b)
  const { x, y, width, height } = ann.rect
  const top = y + height
  const poleH = Math.min(18, Math.max(12, height))
  page.drawRectangle({
    x: x + 0.4,
    y: top - poleH,
    width: 2,
    height: poleH,
    color,
  })
  page.drawRectangle({
    x: x + 2.4,
    y: top - Math.min(11, poleH - 1),
    width: 10,
    height: 7,
    color,
  })

  const boxX = x + 16
  const boxW = Math.max(28, width - 16)
  const boxH = Math.max(28, height)
  const boxY = top - boxH
  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    color: rgb(1, 0.98, 0.86),
    borderColor: color,
    borderWidth: 1,
  })
  drawPdfLabel(page, ann.text, {
    x: boxX + 4,
    y: boxY + boxH - 12,
    size: 9,
    font,
    color: rgb(0.15, 0.12, 0.05),
    maxWidth: Math.max(12, boxW - 8),
    lineHeight: 11,
  })
}

function drawAnnotation(page: PDFPage, ann: Annotation, font: PDFFont): void {
  const a = withAnnotationDefaults(ann)
  const { r, g, b } = hexToRgb(a.color || '#ffe066')
  const stroke = Math.max(1, a.strokeWidth || 1.5)
  const fillOp = Math.max(0, Math.min(1, a.fillOpacity))
  const { x, y, width, height } = a.rect

  if (a.type === 'highlight') {
    page.drawRectangle({
      x,
      y,
      width,
      height,
      color: rgb(r, g, b),
      opacity: fillOp > 0 ? fillOp : 0.38,
      borderWidth: 0,
    })
  } else if (a.type === 'underline') {
    page.drawLine({
      start: { x, y: y + 2 },
      end: { x: x + width, y: y + 2 },
      thickness: stroke,
      color: rgb(r, g, b),
    })
  } else if (a.type === 'strike') {
    page.drawLine({
      start: { x, y: y + height / 2 },
      end: { x: x + width, y: y + height / 2 },
      thickness: stroke,
      color: rgb(r, g, b),
    })
  } else if (a.type === 'rect' || a.type === 'redact') {
    page.drawRectangle({
      x,
      y,
      width,
      height,
      color: a.type === 'redact' ? rgb(0, 0, 0) : fillOp > 0 ? rgb(r, g, b) : undefined,
      borderColor: rgb(r, g, b),
      borderWidth: a.type === 'redact' ? 0 : stroke,
      opacity: a.type === 'redact' ? 1 : fillOp > 0 ? fillOp : 1,
    })
    if (a.type === 'redact') {
      page.drawRectangle({
        x,
        y,
        width,
        height,
        color: rgb(0, 0, 0),
      })
    }
  } else if (a.type === 'ellipse') {
    page.drawEllipse({
      x: x + width / 2,
      y: y + height / 2,
      xScale: width / 2,
      yScale: height / 2,
      color: fillOp > 0 ? rgb(r, g, b) : undefined,
      borderColor: rgb(r, g, b),
      borderWidth: stroke,
      opacity: fillOp > 0 ? fillOp : 1,
    })
  } else if (a.type === 'arrow') {
    drawArrowPdf(
      page,
      x,
      y,
      x + width,
      y + height,
      Math.max(1.5, stroke),
      rgb(r, g, b),
      a.arrowHead,
    )
  } else if (a.type === 'ink' && a.points.length > 1) {
    for (let i = 1; i < ann.points.length; i++) {
      page.drawLine({
        start: ann.points[i - 1],
        end: ann.points[i],
        thickness: Math.max(1, a.strokeWidth || 2),
        color: rgb(r, g, b),
        lineCap: 1,
      })
    }
  } else if (a.type === 'note' && noteStyleOf(a) === 'flag') {
    drawFlagNote(page, a, font)
  } else if (a.type === 'note' || a.type === 'textbox' || a.type === 'stamp') {
    const label = a.type === 'stamp' ? stampDisplayLabel(a) : a.text
    const boxH = Math.max(height, a.type === 'stamp' ? 28 : 22)
    const boxW = Math.max(width, a.type === 'stamp' ? 80 : 24)
    const fillBg = a.type === 'stamp' ? rgb(1, 1, 1) : rgb(1, 0.98, 0.82)
    page.drawRectangle({
      x,
      y,
      width: boxW,
      height: boxH,
      color: fillBg,
      borderColor: rgb(r, g, b),
      borderWidth: Math.max(1, stroke),
      opacity: a.type === 'stamp' && fillOp > 0 ? 0.92 : 0.95,
    })
    if (label.trim()) {
      drawPdfLabel(page, label, {
        x: x + 4,
        y: y + boxH - (a.type === 'stamp' ? 18 : 12),
        size: a.type === 'stamp' ? 12 : 9,
        font,
        color: a.type === 'stamp' ? rgb(r, g, b) : rgb(0.2, 0.2, 0.2),
        maxWidth: Math.max(12, boxW - 8),
        lineHeight: a.type === 'stamp' ? 14 : 11,
      })
    }
  }
}

export async function writeDocument(
  sourceBytes: ArrayBuffer,
  fields: FormField[],
  annotations: Annotation[] = [],
  meta?: DocumentMeta,
): Promise<Uint8Array> {
  let working = sourceBytes
  if (meta) {
    const chrome = await applyChrome(working, meta)
    working = chrome.buffer.slice(
      chrome.byteOffset,
      chrome.byteOffset + chrome.byteLength,
    ) as ArrayBuffer
  }

  const doc = await PDFDocument.load(working, { ignoreEncryption: true })
  removeAllFields(doc)
  const form = doc.getForm()

  const pages = doc.getPages()
  const fontCache = new Map<string, PDFFont>()
  const getFont = async (family: string, bold = false, italic = false) => {
    const style = normalizeTextStyle({ fontFamily: family, fontBold: bold, fontItalic: italic })
    const key = `${style.fontFamily}:${style.fontBold ? 'B' : ''}${style.fontItalic ? 'I' : ''}`
    let f = fontCache.get(key)
    if (!f) {
      f = await embedFont(doc, style.fontFamily, style.fontBold, style.fontItalic)
      fontCache.set(key, f)
    }
    return f
  }

  const noteFont = await getFont('Helvetica')
  for (const ann of annotations) {
    const page = pages[ann.pageIndex]
    if (!page) continue
    drawAnnotation(page, ann, noteFont)
  }

  const radios = new Map<string, FormField[]>()
  const others: FormField[] = []
  const seenNames = new Set<string>()
  const ordered = normalizeFieldsForPdf(fields).sort(
    (a, b) => a.tabOrder - b.tabOrder || a.name.localeCompare(b.name),
  )

  for (const f of ordered) {
    if (f.type === 'radio') {
      const key = f.radioGroup || f.name
      const list = radios.get(key) ?? []
      list.push(f)
      radios.set(key, list)
    } else {
      if (seenNames.has(f.name)) continue
      seenNames.add(f.name)
      others.push(f)
    }
  }

  for (const f of others) {
    const page = pages[f.pageIndex]
    if (!page) continue
    const { x, y, width, height } = f.rect
    const style = normalizeTextStyle(f)
    const font = await getFont(style.fontFamily, style.fontBold, style.fontItalic)

    if (f.type === 'text') {
      try {
        const tf = form.createTextField(f.name)
        if (f.multiline) tf.enableMultiline()
        if (f.readOnly) tf.enableReadOnly()
        if (f.required) tf.enableRequired()
        tf.addToPage(page, {
          x,
          y,
          width,
          height,
          textColor: rgb(0.1, 0.1, 0.12),
          borderWidth: 0,
          font,
        })
        makeWidgetTransparent(tf.acroField)
        try {
          tf.setFontSize(style.fontSize)
        } catch {
          /* ignore */
        }
        try {
          tf.acroField.dict.set(PDFName.of('Q'), doc.context.obj(alignToQuadding(f.align)))
        } catch {
          /* ignore */
        }
        applyUserString(tf.acroField.dict, f)
        if (f.value) {
          try {
            tf.setText(f.value)
          } catch {
            /* ignore */
          }
        }
        // Underline is not part of AcroForm /DA — draw a guide line under filled text.
        if (style.fontUnderline && f.value) {
          page.drawLine({
            start: { x: x + 1, y: y + 1.5 },
            end: { x: x + width - 1, y: y + 1.5 },
            thickness: 0.8,
            color: rgb(0.1, 0.1, 0.12),
          })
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
      } catch (err) {
        console.warn(`Textfeld „${f.name}“ konnte nicht geschrieben werden:`, err)
      }
    } else if (f.type === 'dropdown') {
      const dd = form.createDropdown(f.name)
      const options = f.options.map((s) => s.trim()).filter(Boolean)
      if (options.length) dd.setOptions(options)
      if (f.readOnly) dd.enableReadOnly()
      if (f.required) dd.enableRequired()
      dd.addToPage(page, {
        x,
        y,
        width,
        height,
        textColor: rgb(0.1, 0.1, 0.12),
        borderWidth: 0,
        font,
      })
      makeWidgetTransparent(dd.acroField)
      applyUserString(dd.acroField.dict, f)
      try {
        dd.setFontSize(style.fontSize)
      } catch {
        /* ignore */
      }
      if (f.value && options.includes(f.value)) {
        try {
          dd.select(f.value)
        } catch {
          /* ignore */
        }
      }
    } else if (f.type === 'listbox') {
      const ol = form.createOptionList(f.name)
      const options = f.options.map((s) => s.trim()).filter(Boolean)
      if (options.length) ol.setOptions(options)
      if (f.readOnly) ol.enableReadOnly()
      if (f.required) ol.enableRequired()
      ol.addToPage(page, {
        x,
        y,
        width,
        height,
        textColor: rgb(0.1, 0.1, 0.12),
        borderWidth: 0,
        font,
      })
      makeWidgetTransparent(ol.acroField)
      applyUserString(ol.acroField.dict, f)
      if (f.value && options.includes(f.value)) {
        try {
          ol.select(f.value)
        } catch {
          /* ignore */
        }
      }
    } else if (f.type === 'checkbox') {
      const cb = form.createCheckBox(f.name)
      if (f.readOnly) cb.enableReadOnly()
      if (f.required) cb.enableRequired()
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
    } else if (f.type === 'button') {
      const btn = form.createButton(f.name)
      btn.addToPage(f.buttonLabel || f.name, page, {
        x,
        y,
        width,
        height,
        textColor: rgb(0.1, 0.1, 0.12),
        backgroundColor: rgb(0.94, 0.95, 0.97),
        borderColor: rgb(0.55, 0.58, 0.62),
        borderWidth: 1,
        font,
      })
      applyButtonAction(doc, btn, f.buttonAction)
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
        MK: { BC: [0.7, 0.7, 0.72] },
      })
      const ref = context.register(dict)
      page.node.addAnnot(ref)
      form.acroForm.addField(ref)
      if (f.value) {
        page.drawText(f.value.slice(0, 80), {
          x: x + 6,
          y: y + height / 2 - 4,
          size: Math.max(10, f.fontSize),
          font: await getFont('Times'),
          color: rgb(0.1, 0.15, 0.35),
        })
      }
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

  void degrees
  try {
    return await doc.save({ updateFieldAppearances: true })
  } catch (err) {
    console.warn('Appearance-Update fehlgeschlagen, speichere ohne:', err)
    return doc.save({ updateFieldAppearances: false })
  }
}

export async function writeFields(
  sourceBytes: ArrayBuffer,
  fields: FormField[],
): Promise<Uint8Array> {
  return writeDocument(sourceBytes, fields, [])
}

/** Evaluate simple calculations in-editor for preview. */
export function evaluateCalculations(fields: FormField[]): FormField[] {
  const byName = new Map(fields.map((f) => [f.name, f]))
  return fields.map((f) => {
    if (!f.calculateOp || !f.calculateFrom.length) return f
    const nums = f.calculateFrom.map((n) => Number.parseFloat(byName.get(n)?.value || '0') || 0)
    if (!nums.length) return f
    let result = 0
    switch (f.calculateOp) {
      case 'SUM':
        result = nums.reduce((a, b) => a + b, 0)
        break
      case 'AVG':
        result = nums.reduce((a, b) => a + b, 0) / nums.length
        break
      case 'PRD':
        result = nums.reduce((a, b) => a * b, 1)
        break
      case 'MIN':
        result = Math.min(...nums)
        break
      case 'MAX':
        result = Math.max(...nums)
        break
      case 'SUB':
        result = nums.slice(1).reduce((a, b) => a - b, nums[0] ?? 0)
        break
    }
    return { ...f, value: String(Math.round(result * 1000) / 1000) }
  })
}

/** Clear fill-in values for a button Reset, then recompute calculated fields.
 *  Buttons and read-only fields stay. Acrobat's ResetForm instead restores /DV.
 */
export function resetFormValues(fields: FormField[]): FormField[] {
  const cleared = fields.map((f) => {
    if (f.type === 'button' || f.readOnly) return f
    if (f.type === 'checkbox' || f.type === 'radio') return { ...f, checked: false }
    return { ...f, value: '', richValue: '' }
  })
  return evaluateCalculations(cleared)
}
