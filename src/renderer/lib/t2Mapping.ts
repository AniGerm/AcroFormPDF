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

export interface T2PlaceholderMapping {
  feldname: string
  alternativeBezeichnung: string
  platzhalterzuordnung: string
}

/** Sidecar T2med imports as „…meta.json“ under Vorlagenzusatzdaten. */
export function t2MetaDocument(fields: FormField[]): { platzhalterzuordnungen: T2PlaceholderMapping[] } {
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
        alternativeBezeichnung: f.tooltip || toKlarname(placeholder),
        platzhalterzuordnung: placeholder,
      })
      continue
    }
    rows.push({
      feldname: f.name,
      alternativeBezeichnung: f.tooltip || toKlarname(placeholder),
      platzhalterzuordnung: placeholder,
    })
  }
  return { platzhalterzuordnungen: rows }
}

export function t2MetaJson(fields: FormField[]): string {
  return JSON.stringify(t2MetaDocument(fields), null, 2)
}
