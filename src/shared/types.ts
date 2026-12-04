export type FieldType = 'text' | 'dropdown' | 'checkbox' | 'radio' | 'signature'

export type TextAlign = 'left' | 'center' | 'right'

export type CalculateOp = 'SUM' | 'AVG' | 'PRD' | 'MIN' | 'MAX' | 'SUB'

/** Rectangle in PDF user space (origin bottom-left), points. */
export interface PdfRect {
  x: number
  y: number
  width: number
  height: number
}

export interface FormField {
  id: string
  name: string
  type: FieldType
  pageIndex: number
  rect: PdfRect
  fontSize: number
  fontFamily: string
  align: TextAlign
  multiline: boolean
  options: string[]
  /** Shared name for radio button groups (AcroForm field name). */
  radioGroup: string
  exportValue: string
  /** Field names that feed a simple AFSimple_Calculate. */
  calculateFrom: string[]
  calculateOp: CalculateOp | null
  /** Raw calculate JS preserved from existing PDFs when not a simple formula. */
  calculateScript: string | null
}

export interface FavoriteField {
  id: string
  name: string
  type: FieldType
  fontSize: number
  fontFamily: string
  align: TextAlign
  multiline: boolean
  options: string[]
  radioGroup: string
  exportValue: string
  label?: string
}

export interface AppSettings {
  githubRepo: string
  lastZoom: number
  checkUpdatesOnStart: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  githubRepo: 'AniGerm/AcroFormPDF',
  lastZoom: 1.15,
  checkUpdatesOnStart: true,
}

export const DEFAULT_FIELD: Omit<FormField, 'id' | 'name' | 'pageIndex' | 'rect'> = {
  type: 'text',
  fontSize: 11,
  fontFamily: 'Helvetica',
  align: 'left',
  multiline: false,
  options: [],
  radioGroup: '',
  exportValue: 'Yes',
  calculateFrom: [],
  calculateOp: null,
  calculateScript: null,
}

export type ToolMode =
  | 'select'
  | 'text'
  | 'dropdown'
  | 'checkbox'
  | 'radio'
  | 'signature'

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

export function createFieldId(): string {
  return `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function defaultFieldName(type: FieldType, existing: string[]): string {
  const base =
    type === 'text'
      ? 'Text'
      : type === 'dropdown'
        ? 'Auswahl'
        : type === 'checkbox'
          ? 'Check'
          : type === 'radio'
            ? 'Radio'
            : 'Signatur'
  let n = 1
  let name = `${base}${n}`
  const set = new Set(existing)
  while (set.has(name)) {
    n += 1
    name = `${base}${n}`
  }
  return name
}
