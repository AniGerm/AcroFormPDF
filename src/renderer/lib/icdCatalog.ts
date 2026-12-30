import type { FormField } from '../../shared/types'
import type { IcdCatalogEntry } from '../../shared/icd'

/** ICD-10 Sicherungsbuchstaben (T2: `F06.3 G`). */
const SAFETY_LETTER = /^[GVZASEUR]$/i

/**
 * Normalize a raw T2/ICD token to a lookup code.
 * `F06.3 G` / `F06.3G` / `f06.3` → `F06.3`
 */
export function normalizeIcdCode(raw: string): string {
  let s = raw.trim().toUpperCase().replace(/\s+/g, ' ')
  if (!s) return ''
  // "F06.3 G" — code + space + safety letter
  const spaced = /^([A-Z]\d{2}(?:\.\d{1,4})?)\s+([A-Z])$/.exec(s)
  if (spaced && SAFETY_LETTER.test(spaced[2]!)) return spaced[1]!
  // "F06.3G" — glued safety letter
  const glued = /^([A-Z]\d{2}(?:\.\d{1,4})?)([A-Z])$/.exec(s)
  if (glued && SAFETY_LETTER.test(glued[2]!)) return glued[1]!
  // Already a bare code
  const bare = /^[A-Z]\d{2}(?:\.\d{1,4})?$/.exec(s)
  if (bare) return bare[0]
  return s.replace(/\s+/g, '')
}

/** Split a multi-code ICD field value into normalized codes. */
export function parseIcdList(raw: string): string[] {
  if (!raw.trim()) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of raw.split(/[,;]+/)) {
    const code = normalizeIcdCode(part)
    if (!code || seen.has(code)) continue
    seen.add(code)
    out.push(code)
  }
  return out
}

export type IcdLabelMap = Record<string, string> | Map<string, string>

export function catalogToLabelMap(entries: IcdCatalogEntry[]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const e of entries) {
    map[e.code.toUpperCase()] = e.label
  }
  return map
}

export function resolveIcdLabel(code: string, catalog: IcdLabelMap): string {
  const key = normalizeIcdCode(code)
  if (!key) return ''
  if (catalog instanceof Map) return catalog.get(key) ?? ''
  return catalog[key] ?? ''
}

/** Resolve Klartext for one ICD field value (comma-joined labels). */
export function resolveIcdKlartext(value: string, catalog: IcdLabelMap): string {
  return parseIcdList(value)
    .map((c) => resolveIcdLabel(c, catalog))
    .filter(Boolean)
    .join(', ')
}

/**
 * For every field with `icdKlartextFieldId`, write Klartext into the linked field.
 * Multiple codes → labels joined with `, `.
 */
export function syncIcdKlartexte(
  fields: FormField[],
  catalog: IcdLabelMap,
): FormField[] {
  const catalogSize = catalog instanceof Map ? catalog.size : Object.keys(catalog).length
  // Empty catalog would resolve every code to "" and wipe stored Klartext.
  if (!catalogSize) return fields
  const byId = new Map(fields.map((f) => [f.id, f]))
  const updates = new Map<string, string>()
  for (const f of fields) {
    const targetId = f.icdKlartextFieldId
    if (!targetId) continue
    const target = byId.get(targetId)
    if (!target) continue
    const label = resolveIcdKlartext(f.value, catalog)
    if (target.value !== label) updates.set(targetId, label)
  }
  if (!updates.size) return fields
  return fields.map((f) => {
    if (!updates.has(f.id)) return f
    return { ...f, value: updates.get(f.id)!, richValue: undefined }
  })
}

/** Heuristic: ICD / Diagnosen field that may offer Klartext linking. */
export function looksLikeIcdField(field: FormField): boolean {
  if (field.icdKlartextFieldId) return true
  const blob = `${field.placeholder ?? ''} ${field.name} ${field.tooltip}`.toLowerCase()
  return (
    blob.includes('diagnosen.ausgewaehlte') ||
    blob.includes('diagnosen.ausgewählte') ||
    blob.includes('ausgewaehlte diagnosen') ||
    /\bicd\b/.test(blob) ||
    /diagnosen\./.test(blob)
  )
}
