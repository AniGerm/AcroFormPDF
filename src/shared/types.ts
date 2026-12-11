export type FieldType =
  | 'text'
  | 'dropdown'
  | 'listbox'
  | 'checkbox'
  | 'radio'
  | 'signature'
  | 'button'

export type TextAlign = 'left' | 'center' | 'right'
export type CalculateOp = 'SUM' | 'AVG' | 'PRD' | 'MIN' | 'MAX' | 'SUB'
export type FieldFormat = 'none' | 'number' | 'date' | 'percent'
/** In-app push-button action. Print/reset/calculate are also written as PDF actions. */
export type ButtonAction = 'none' | 'print' | 'save' | 'reset' | 'calculate'

export type AnnotationType =
  | 'highlight'
  | 'note'
  | 'underline'
  | 'strike'
  | 'ink'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'stamp'
  | 'textbox'
  | 'redact'

/** Rectangle in PDF user space (origin bottom-left), points. */
export interface PdfRect {
  x: number
  y: number
  width: number
  height: number
}

export interface PdfPoint {
  x: number
  y: number
}

export interface FormField {
  id: string
  name: string
  type: FieldType
  pageIndex: number
  rect: PdfRect
  fontSize: number
  fontFamily: string
  fontBold: boolean
  fontItalic: boolean
  fontUnderline: boolean
  align: TextAlign
  multiline: boolean
  options: string[]
  radioGroup: string
  exportValue: string
  value: string
  /** Optional HTML for mixed formatting in the editor; `value` stays plain for AcroForm/T2med. */
  richValue?: string
  checked: boolean
  required: boolean
  readOnly: boolean
  tooltip: string
  /** T2med placeholder, e.g. `${Patient.nachname}`. Not the PDF field name. */
  placeholder?: string
  format: FieldFormat
  tabOrder: number
  buttonLabel: string
  /** Honored in fill mode. `save` stays in-app; the others are also stored as PDF actions. */
  buttonAction: ButtonAction
  calculateFrom: string[]
  calculateOp: CalculateOp | null
  calculateScript: string | null
  /**
   * ID of the text field that receives ICD Klartext from the local catalog
   * when this field’s value holds ICD-10 codes (e.g. `F06.3 G`).
   * Session / editor state only — not written into AcroForm.
   */
  icdKlartextFieldId?: string | null
}

export interface Annotation {
  id: string
  type: AnnotationType
  pageIndex: number
  rect: PdfRect
  color: string
  text: string
  author: string
  createdAt: string
  /** Ink stroke in PDF coords. */
  points: PdfPoint[]
  strokeWidth: number
  stampKind: 'approved' | 'draft' | 'confidential' | 'sign' | 'custom'
  /** 0–1 fill alpha (rect, ellipse, highlight). */
  fillOpacity: number
  arrowHead: 'triangle' | 'none'
  /**
   * Notes only. `box` is a text area; `flag` is a pin at the click point
   * with a comment callout. Omitted on older notes — treat as `box`.
   */
  noteStyle?: 'box' | 'flag'
}

export interface FavoriteField {
  id: string
  name: string
  type: FieldType
  fontSize: number
  fontFamily: string
  fontBold?: boolean
  fontItalic?: boolean
  fontUnderline?: boolean
  align: TextAlign
  multiline: boolean
  options: string[]
  radioGroup: string
  exportValue: string
  required?: boolean
  tooltip?: string
  placeholder?: string
  format?: FieldFormat
  label?: string
}

export interface DocumentMeta {
  headerText: string
  footerText: string
  watermarkText: string
  watermarkOpacity: number
}

export interface AppSettings {
  githubRepo: string
  lastZoom: number
  checkUpdatesOnStart: boolean
  darkMode: boolean
  snapToGrid: boolean
  gridSize: number
  authorName: string
  fitMode: FitMode
  /** Filename suffix for T2med sidecar next to the PDF, e.g. `.json` or `.Meta.JSON`. */
  t2MetaSuffix: string
  /** Show empty field names as light fill-in hints (editor only, not printed). */
  showFieldHints: boolean
  /** Recently opened PDF paths (newest first). */
  recentPdfPaths: string[]
}

export type UnsavedDialogChoice = 'save' | 'discard' | 'cancel'

export type FitMode = 'custom' | 'width' | 'page'

export const DEFAULT_SETTINGS: AppSettings = {
  githubRepo: 'AniGerm/AcroFormPDF',
  lastZoom: 1.15,
  checkUpdatesOnStart: true,
  darkMode: false,
  snapToGrid: true,
  gridSize: 8,
  authorName: '',
  fitMode: 'custom',
  t2MetaSuffix: '_meta.json',
  showFieldHints: true,
  recentPdfPaths: [],
}

export const DEFAULT_FIELD: Omit<FormField, 'id' | 'name' | 'pageIndex' | 'rect'> = {
  type: 'text',
  fontSize: 11,
  fontFamily: 'Helvetica',
  fontBold: false,
  fontItalic: false,
  fontUnderline: false,
  align: 'left',
  multiline: false,
  options: [],
  radioGroup: '',
  exportValue: 'Yes',
  value: '',
  richValue: '',
  checked: false,
  required: false,
  readOnly: false,
  tooltip: '',
  placeholder: '',
  format: 'none',
  tabOrder: 0,
  buttonLabel: 'OK',
  buttonAction: 'none',
  calculateFrom: [],
  calculateOp: null,
  calculateScript: null,
  icdKlartextFieldId: null,
}

export const DEFAULT_DOC_META: DocumentMeta = {
  headerText: '',
  footerText: '',
  watermarkText: '',
  watermarkOpacity: 0.18,
}

export type ToolMode =
  | 'select'
  | 'fill'
  | 'text'
  | 'dropdown'
  | 'listbox'
  | 'checkbox'
  | 'radio'
  | 'signature'
  | 'button'
  | 'highlight'
  | 'note'
  | 'flag'
  | 'underline'
  | 'strike'
  | 'ink'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'stamp'
  | 'textbox'
  | 'redact'

export type MenuAction =
  | 'open'
  | 'save'
  | 'save-as'
  | 'close-tab'
  | 'print'
  | 'export-fields-json'
  | 'export-fields-csv'
  | 'export-fdf'
  | 'export-xfdf'
  | 'import-fdf'
  | 'import-xfdf'
  | 'export-favorites'
  | 'import-favorites'
  | 'export-png'
  | 'export-jpeg'
  | 'export-pdfa'
  | 'flatten'
  | 'merge'
  | 'extract-pages'
  | 'email'
  | 'undo'
  | 'redo'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'analyze-form'
  | 'select-all'
  | 'settings'
  | 'check-updates'
  | 'reveal'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'fit-width'
  | 'fit-page'
  | 'rotate-view-cw'
  | 'rotate-view-ccw'
  | 'rotate-page-cw'
  | 'delete-page'
  | 'insert-blank-page'
  | 'delete-selected'
  | 'shortcuts'
  | 'open-fill-demo'
  | 'export-t2-meta'
  | 'toggle-dark'
  | 'toggle-snap'
  | 'toggle-nav'
  | 'find'

export interface UpdateStatus {
  phase: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'
  currentVersion: string
  latestVersion: string | null
  available: boolean
  downloadPercent: number
  message: string | null
  error: string | null
  assetName: string | null
  assetUrl: string | null
}

export interface PageSize {
  width: number
  height: number
}

export interface BookmarkItem {
  title: string
  pageIndex: number
  children?: BookmarkItem[]
}

export interface SearchHit {
  pageIndex: number
  text: string
  /** Approximate rect in PDF coords for first match glyph cluster. */
  rect: PdfRect | null
}

export interface EditorSnapshot {
  fields: FormField[]
  annotations: Annotation[]
  meta: DocumentMeta
  pageOrder: number[] | null
}

export function createFieldId(): string {
  return `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function createAnnotationId(): string {
  return `a_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function createDocId(): string {
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function defaultFieldName(type: FieldType, existing: string[]): string {
  const base: Record<FieldType, string> = {
    text: 'Text',
    dropdown: 'Auswahl',
    listbox: 'Liste',
    checkbox: 'Check',
    radio: 'Radio',
    signature: 'Signatur',
    button: 'Button',
  }
  let n = 1
  let name = `${base[type]}${n}`
  const set = new Set(existing)
  while (set.has(name)) {
    n += 1
    name = `${base[type]}${n}`
  }
  return name
}

export function fieldsToCsv(fields: FormField[]): string {
  const header =
    'name,type,page,value,options,radioGroup,required,readOnly,tooltip,format,tabOrder'
  const rows = fields.map((f) => {
    const opts = f.options.join('|').replaceAll('"', '""')
    const value = (f.value || (f.checked ? 'Yes' : '')).replaceAll('"', '""')
    const tip = f.tooltip.replaceAll('"', '""')
    return `"${f.name}","${f.type}",${f.pageIndex + 1},"${value}","${opts}","${f.radioGroup}",${f.required},${f.readOnly},"${tip}","${f.format}",${f.tabOrder}`
  })
  return [header, ...rows].join('\n')
}

export function snapValue(v: number, grid: number, enabled: boolean): number {
  if (!enabled || grid <= 0) return v
  return Math.round(v / grid) * grid
}

export function snapRect(rect: PdfRect, grid: number, enabled: boolean): PdfRect {
  if (!enabled) return rect
  return {
    x: snapValue(rect.x, grid, true),
    y: snapValue(rect.y, grid, true),
    width: Math.max(grid, snapValue(rect.width, grid, true)),
    height: Math.max(grid, snapValue(rect.height, grid, true)),
  }
}
