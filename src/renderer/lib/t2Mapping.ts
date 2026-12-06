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

/** Matches T2med „Platzhalterzuordnung“ columns (PascalCase for .NET). */
export interface T2PlaceholderMapping {
  Feldname: string
  AlternativeBezeichnung: string
  Platzhalterzuordnung: string
}

export interface T2MetaDocument {
  Platzhalterzuordnungen: T2PlaceholderMapping[]
}

/** Official T2med docs: file named „…meta.json“ (dialog filters often hide plain *.json). */
const DEFAULT_SUFFIX = '.meta.json'

/** Normalize user setting to a dotted suffix like `.json` or `.Meta.JSON`. */
export function normalizeMetaSuffix(raw: string | undefined | null): string {
  const t = (raw ?? DEFAULT_SUFFIX).trim()
  if (!t) return DEFAULT_SUFFIX
  const withDot = t.startsWith('.') ? t : `.${t}`
  return withDot
}

export function t2MetaPathForPdf(pdfPath: string, suffix?: string): string {
  const s = normalizeMetaSuffix(suffix)
  return pdfPath.replace(/\.pdf$/i, s)
}

export function t2MetaSuggestedName(pdfName: string, suffix?: string): string {
  const s = normalizeMetaSuffix(suffix)
  const base = pdfName
    .replace(/\.pdf$/i, '')
    .replace(/\.Meta\.JSON$/i, '')
    .replace(/\.meta\.json$/i, '')
    .replace(/\.json$/i, '')
  return `${base || 'formular'}${s}`
}

/** Force the configured sidecar suffix onto a chosen save path. */
export function ensureMetaJsonPath(filePath: string, suffix?: string): string {
  const s = normalizeMetaSuffix(suffix)
  if (new RegExp(`${escapeReg(s)}$`, 'i').test(filePath)) {
    return filePath.replace(new RegExp(`${escapeReg(s)}$`, 'i'), s)
  }
  if (/\.Meta\.JSON$/i.test(filePath)) return filePath.replace(/\.Meta\.JSON$/i, s)
  if (/\.meta\.json$/i.test(filePath)) return filePath.replace(/\.meta\.json$/i, s)
  if (/\.json$/i.test(filePath)) return filePath.replace(/\.json$/i, s)
  return `${filePath}${s}`
}

function escapeReg(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Sidecar T2med imports under Vorlagenzusatzdaten. */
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
        Feldname: key,
        AlternativeBezeichnung: f.tooltip || toKlarname(placeholder),
        Platzhalterzuordnung: placeholder,
      })
      continue
    }
    rows.push({
      Feldname: f.name,
      AlternativeBezeichnung: f.tooltip || toKlarname(placeholder),
      Platzhalterzuordnung: placeholder,
    })
  }
  return { Platzhalterzuordnungen: rows }
}

/** UTF-8 with BOM — Windows/.NET file pickers often expect it. */
export function t2MetaJson(fields: FormField[]): string {
  return `\uFEFF${JSON.stringify(t2MetaDocument(fields), null, 2)}\n`
}
