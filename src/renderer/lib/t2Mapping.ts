import type { FormField } from '../../shared/types'
import { toKlarname } from './t2Catalog'

/** PDF field names treat "." as a parent/child separator. */
export function isPdfNameSafe(name: string): boolean {
  const n = name.trim()
  return n.length > 0 && !/[.${}()]/.test(n)
}

export function asPlaceholder(raw: string): string {
  const t = raw.trim()
  if (!t) return ''
  if (t.startsWith('${') && t.endsWith('}')) return t
  if (/^[A-Za-zÄÖÜäöü0-9_]+\.[A-Za-zÄÖÜäöü0-9_]/.test(t)) return `\${${t}}`
  return ''
}

function uniqueName(base: string, used: Set<string>): string {
  const root = base.trim() || 'Feld'
  if (!used.has(root)) {
    used.add(root)
    return root
  }
  let i = 2
  while (used.has(`${root} ${i}`)) i += 1
  const next = `${root} ${i}`
  used.add(next)
  return next
}

function safeBase(name: string, placeholder: string): string {
  if (isPdfNameSafe(name)) return name.trim()
  if (placeholder) return toKlarname(placeholder)
  const stripped = name.replace(/[.${}()]/g, ' ').replace(/\s+/g, ' ').trim()
  return stripped || 'Feld'
}

/**
 * Turn `${Patient.nachname}` into a flat PDF name (`Nachname`) and keep the
 * placeholder beside it. Dots would otherwise merge text and choice fields
 * under one parent, so T2med never lists the dropdowns.
 */
export function normalizeFieldsForPdf(
  fields: FormField[],
  alreadyUsed: Iterable<string> = [],
): FormField[] {
  const used = new Set(alreadyUsed)
  const groupMap = new Map<string, string>()
  for (const f of fields) {
    const group = f.radioGroup?.trim()
    if (!group || groupMap.has(group) || isPdfNameSafe(group)) continue
    groupMap.set(group, uniqueName(toKlarname(asPlaceholder(group) || group), used))
  }

  return fields.map((f) => {
    const fromName = asPlaceholder(f.name)
    const placeholder = (f.placeholder || '').trim() || fromName
    const name = uniqueName(safeBase(f.name, placeholder), used)
    const radioGroup = f.radioGroup?.trim()
      ? isPdfNameSafe(f.radioGroup) && !groupMap.has(f.radioGroup)
        ? f.radioGroup.trim()
        : (groupMap.get(f.radioGroup) ?? f.radioGroup.trim())
      : f.radioGroup
    return {
      ...f,
      name,
      placeholder,
      radioGroup,
      tooltip: f.tooltip || (placeholder ? toKlarname(placeholder) : ''),
    }
  })
}

/**
 * Exact shape from T2med export ZIP (`Barthelindex_meta.json`):
 * `{ "mapping": [{ "feldname", "platzhalter", "alternativbezeichnung" }] }`
 */
export interface T2PlaceholderMapping {
  feldname: string
  platzhalter: string
  alternativbezeichnung: string
}

/** Exact T2med sidecar shape — only `mapping` (no extra top-level keys). */
export interface T2MetaDocument {
  mapping: T2PlaceholderMapping[]
}

/**
 * AcroFormPDF-only sidecar (`Formular_acroform.json`), never written into T2 `_meta.json`.
 * Maps ICD field name → Klartext field name.
 */
export interface AcroformSidecar {
  icdKlartextByField?: Record<string, string>
}

/**
 * T2med ZIP export uses `Name_meta.json` next to `Name.pdf`
 * (underscore, not `Name.meta.json`).
 */
const DEFAULT_SUFFIX = '_meta.json'

/** Normalize user setting; default matches official T2med export. */
export function normalizeMetaSuffix(raw: string | undefined | null): string {
  const t = (raw ?? DEFAULT_SUFFIX).trim()
  if (!t) return DEFAULT_SUFFIX
  if (t.startsWith('.') || t.startsWith('_')) return t
  return `.${t}`
}

export function t2MetaPathForPdf(pdfPath: string, suffix?: string): string {
  const s = normalizeMetaSuffix(suffix)
  return pdfPath.replace(/\.pdf$/i, s)
}

/** Basename without `.pdf`, e.g. `/a/Formular.pdf` → `Formular`. */
export function pdfBaseName(pdfPath: string): string {
  const leaf = pdfPath.split(/[/\\]/).pop() || 'formular.pdf'
  return leaf.replace(/\.pdf$/i, '') || 'formular'
}

/**
 * Package folder for PDF + meta.
 * `/a/Formular.pdf` → `/a/Formular/`
 * `/a/Formular/Formular.pdf` (already packaged) → `/a/Formular/`
 */
export function t2PackageDirForPdf(pdfPath: string): string {
  const base = pdfBaseName(pdfPath)
  const sep = pdfPath.includes('\\') && !pdfPath.includes('/') ? '\\' : '/'
  const parts = pdfPath.split(/[/\\]/)
  const parent = parts.slice(0, -1).join(sep)
  const parentBase = parts.length >= 2 ? parts[parts.length - 2] : ''
  if (parentBase === base) return parent || base
  return parent ? `${parent}${sep}${base}` : base
}

/** `/a/Formular.pdf` → `/a/Formular/Formular.pdf` */
export function t2PdfPathInPackage(pdfPath: string): string {
  const base = pdfBaseName(pdfPath)
  const dir = t2PackageDirForPdf(pdfPath)
  const sep = pdfPath.includes('\\') && !pdfPath.includes('/') ? '\\' : '/'
  return `${dir}${sep}${base}.pdf`
}

/**
 * Meta inside the package folder next to the PDF:
 * `/a/Formular.pdf` → `/a/Formular/Formular_meta.json`.
 */
export function t2MetaPathInSubdir(pdfPath: string, suffix?: string): string {
  const s = normalizeMetaSuffix(suffix)
  const base = pdfBaseName(pdfPath)
  const dir = t2PackageDirForPdf(pdfPath)
  const sep = pdfPath.includes('\\') && !pdfPath.includes('/') ? '\\' : '/'
  return `${dir}${sep}${base}${s}`
}

/** ZIP next to PDF: `/a/Formular.pdf` → `/a/Formular.zip`. */
export function t2ZipPathForPdf(pdfPath: string): string {
  return pdfPath.replace(/\.pdf$/i, '.zip')
}

export function t2MetaSuggestedName(pdfName: string, suffix?: string): string {
  const s = normalizeMetaSuffix(suffix)
  const base = pdfName
    .replace(/\.pdf$/i, '')
    .replace(/_meta\.json$/i, '')
    .replace(/\.Meta\.JSON$/i, '')
    .replace(/\.meta\.json$/i, '')
    .replace(/\.json$/i, '')
  return `${base || 'formular'}${s}`
}

export type SaveExportMode = 'pdf' | 'meta-subdir' | 'zip'

/** Force the configured sidecar suffix onto a chosen save path. */
export function ensureMetaJsonPath(filePath: string, suffix?: string): string {
  const s = normalizeMetaSuffix(suffix)
  if (new RegExp(`${escapeReg(s)}$`, 'i').test(filePath)) {
    return filePath.replace(new RegExp(`${escapeReg(s)}$`, 'i'), s)
  }
  if (/_meta\.json$/i.test(filePath)) return filePath.replace(/_meta\.json$/i, s)
  if (/\.Meta\.JSON$/i.test(filePath)) return filePath.replace(/\.Meta\.JSON$/i, s)
  if (/\.meta\.json$/i.test(filePath)) return filePath.replace(/\.meta\.json$/i, s)
  if (/\.json$/i.test(filePath)) return filePath.replace(/\.json$/i, s)
  return `${filePath}${s}`
}

function escapeReg(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Sidecar matching T2med `*_meta.json` export — mapping only. */
export function t2MetaDocument(fields: FormField[]): T2MetaDocument {
  const rows: T2PlaceholderMapping[] = []
  const seenRadio = new Set<string>()
  for (const f of fields) {
    const placeholder = (f.placeholder || '').trim()
    if (!placeholder) continue
    if (f.type === 'radio') {
      const key = f.radioGroup || f.name
      if (seenRadio.has(key)) continue
      seenRadio.add(key)
      rows.push({
        feldname: key,
        platzhalter: placeholder,
        alternativbezeichnung: f.tooltip && f.tooltip !== toKlarname(placeholder) ? f.tooltip : '',
      })
      continue
    }
    rows.push({
      feldname: f.name,
      platzhalter: placeholder,
      alternativbezeichnung: f.tooltip && f.tooltip !== toKlarname(placeholder) ? f.tooltip : '',
    })
  }
  return { mapping: rows }
}

export function acroformSidecarPathForPdf(pdfPath: string): string {
  return pdfPath.replace(/\.pdf$/i, '_acroform.json')
}

export function acroformSidecarFromFields(fields: FormField[]): AcroformSidecar | null {
  const byId = new Map(fields.map((f) => [f.id, f]))
  const icdKlartextByField: Record<string, string> = {}
  for (const f of fields) {
    if (!f.icdKlartextFieldId) continue
    const target = byId.get(f.icdKlartextFieldId)
    if (target) icdKlartextByField[f.name] = target.name
  }
  if (!Object.keys(icdKlartextByField).length) return null
  return { icdKlartextByField }
}

export function acroformSidecarJson(fields: FormField[]): string | null {
  const doc = acroformSidecarFromFields(fields)
  return doc ? `${JSON.stringify(doc)}\n` : null
}

/** Apply placeholders from T2 `_meta.json` (ignores unknown top-level keys). */
export function applyT2MetaToFields(
  fields: FormField[],
  meta: T2MetaDocument | null | undefined,
): FormField[] {
  if (!meta?.mapping?.length) return fields
  const byName = new Map(meta.mapping.map((m) => [m.feldname, m]))
  return fields.map((f) => {
    const row = byName.get(f.name)
    if (!row) return f
    return {
      ...f,
      placeholder: row.platzhalter?.trim() || f.placeholder,
      tooltip:
        row.alternativbezeichnung?.trim() &&
        (!f.tooltip || f.tooltip === toKlarname(f.placeholder ?? ''))
          ? row.alternativbezeichnung
          : f.tooltip || row.alternativbezeichnung || '',
    }
  })
}

/** Apply ICD→Klartext links from `_acroform.json` (or legacy `meta.acroform`). */
export function applyAcroformSidecar(
  fields: FormField[],
  sidecar: AcroformSidecar | null | undefined,
): FormField[] {
  const links = sidecar?.icdKlartextByField
  if (!links || !Object.keys(links).length) return fields
  const idByName = new Map(fields.map((f) => [f.name, f.id]))
  return fields.map((f) => {
    const targetName = links[f.name]
    if (!targetName) return f
    const tid = idByName.get(targetName)
    return tid ? { ...f, icdKlartextFieldId: tid } : f
  })
}

export function parseT2MetaJson(raw: string): T2MetaDocument | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const mapping = (parsed as T2MetaDocument).mapping
    if (!Array.isArray(mapping)) return null
    // Always return mapping-only so we never re-emit foreign keys to T2.
    return { mapping: mapping as T2PlaceholderMapping[] }
  } catch {
    return null
  }
}

/** Legacy: older builds stored links inside `_meta.json` under `acroform`. */
export function legacyAcroformFromMetaRaw(raw: string): AcroformSidecar | null {
  try {
    const parsed = JSON.parse(raw) as { acroform?: AcroformSidecar }
    const links = parsed?.acroform?.icdKlartextByField
    if (!links || !Object.keys(links).length) return null
    return { icdKlartextByField: links }
  } catch {
    return null
  }
}

export function parseAcroformSidecarJson(raw: string): AcroformSidecar | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const links = (parsed as AcroformSidecar).icdKlartextByField
    if (!links || typeof links !== 'object') return null
    return { icdKlartextByField: links }
  } catch {
    return null
  }
}

/** Compact UTF-8 JSON like T2med export (no BOM) — mapping only. */
export function t2MetaJson(fields: FormField[]): string {
  return `${JSON.stringify(t2MetaDocument(fields))}\n`
}
