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
  type CalculateOp,
  type DocumentMeta,
  type FormField,
  type PageSize,
  type TextAlign,
} from '../../shared/types'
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

/** Parse `/DA` like `/Helv 11 Tf 0 g` into editor font flags. */
function parseDefaultAppearance(da: string): Partial<
  Pick<FormField, 'fontFamily' | 'fontSize' | 'fontBold' | 'fontItalic'>
> {
  const m = /\/([A-Za-z]+)(?:[-_]([A-Za-z]+))?\s+([\d.]+)\s+Tf/.exec(da)
  if (!m) return {}
  const base = (m[1] || 'Helv').toLowerCase()
  const suffix = (m[2] || '').toLowerCase()
  let fontFamily = 'Helvetica'
  if (base.startsWith('ti') || base.includes('times')) fontFamily = 'Times'
  else if (base.startsWith('cour')) fontFamily = 'Courier'
  const bold = suffix.includes('bold') || base.includes('bold')
  const italic =
    suffix.includes('oblique') ||
    suffix.includes('italic') ||
    base.includes('oblique') ||
    base.includes('italic')
  const fontSize = Number.parseFloat(m[3] || '')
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

function drawAnnotation(page: PDFPage, ann: Annotation, font: PDFFont): void {
  const { r, g, b } = hexToRgb(ann.color || '#ffe066')
  const { x, y, width, height } = ann.rect

  if (ann.type === 'highlight') {
    page.drawRectangle({
      x,
      y,
      width,
      height,
      color: rgb(r, g, b),
      opacity: 0.38,
      borderWidth: 0,
    })
  } else if (ann.type === 'underline') {
    page.drawLine({
      start: { x, y: y + 2 },
      end: { x: x + width, y: y + 2 },
      thickness: Math.max(1, ann.strokeWidth || 1.5),
      color: rgb(r, g, b),
    })
  } else if (ann.type === 'strike') {
    page.drawLine({
      start: { x, y: y + height / 2 },
      end: { x: x + width, y: y + height / 2 },
      thickness: Math.max(1, ann.strokeWidth || 1.5),
      color: rgb(r, g, b),
    })
  } else if (ann.type === 'rect' || ann.type === 'redact') {
    page.drawRectangle({
      x,
      y,
      width,
      height,
      color: ann.type === 'redact' ? rgb(0, 0, 0) : undefined,
      borderColor: rgb(r, g, b),
      borderWidth: ann.type === 'redact' ? 0 : Math.max(1, ann.strokeWidth || 1.5),
      opacity: ann.type === 'redact' ? 1 : 0.15,
    })
    if (ann.type === 'redact') {
      page.drawRectangle({
        x,
        y,
        width,
        height,
        color: rgb(0, 0, 0),
      })
    }
  } else if (ann.type === 'ellipse') {
    page.drawEllipse({
      x: x + width / 2,
      y: y + height / 2,
      xScale: width / 2,
      yScale: height / 2,
      borderColor: rgb(r, g, b),
      borderWidth: Math.max(1, ann.strokeWidth || 1.5),
      opacity: 0.9,
    })
  } else if (ann.type === 'arrow') {
    page.drawLine({
      start: { x, y },
      end: { x: x + width, y: y + height },
      thickness: Math.max(1.5, ann.strokeWidth || 2),
      color: rgb(r, g, b),
    })
    page.drawCircle({
      x: x + width,
      y: y + height,
      size: 3,
      color: rgb(r, g, b),
    })
  } else if (ann.type === 'ink' && ann.points.length > 1) {
    for (let i = 1; i < ann.points.length; i++) {
      page.drawLine({
        start: ann.points[i - 1],
        end: ann.points[i],
        thickness: Math.max(1, ann.strokeWidth || 2),
        color: rgb(r, g, b),
        lineCap: 1,
      })
    }
  } else if (ann.type === 'note' || ann.type === 'textbox' || ann.type === 'stamp') {
    const label =
      ann.type === 'stamp'
        ? ann.stampKind === 'approved'
          ? 'GENEHMIGT'
          : ann.stampKind === 'draft'
            ? 'ENTWURF'
            : ann.stampKind === 'confidential'
              ? 'VERTRAULICH'
              : ann.stampKind === 'sign'
                ? 'UNTERSCHRIFT'
                : ann.text || 'STEMPEL'
        : ann.text || (ann.type === 'note' ? 'Notiz' : '')
    page.drawRectangle({
      x,
      y,
      width: Math.max(width, 80),
      height: Math.max(height, 28),
      color: rgb(1, 0.98, 0.82),
      borderColor: rgb(r, g, b),
      borderWidth: 1,
      opacity: 0.95,
    })
    if (label) {
      page.drawText(label.slice(0, 240), {
        x: x + 4,
        y: y + Math.max(height, 28) - 14,
        size: ann.type === 'stamp' ? 12 : 9,
        font,
        color: rgb(0.2, 0.2, 0.2),
        maxWidth: Math.max(width, 80) - 8,
        lineHeight: 11,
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
