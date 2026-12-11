import type { FormField } from '../../shared/types'
import { parseIcdList } from './icdCatalog'

/** T2med diagnosis-slot keys for separate PDF fields (official: schluessel=01 …). */
export const DIAGNOSE_SLOT_KEYS = ['01', '02', '03', '04'] as const
export type DiagnoseSlotKey = (typeof DIAGNOSE_SLOT_KEYS)[number]
export type DiagnoseSlot = 1 | 2 | 3 | 4

const DIAG_FN = 'Diagnosen.ausgewaehlteDiagnosen'
const SLOT_KEY_SET = new Set<string>(DIAGNOSE_SLOT_KEYS)

/** Build ICD-only placeholder for one T2 diagnosis slot. */
export function diagnosePlaceholderIcd10(slotKey: string): string {
  const key = normalizeSchluessel(slotKey) || '01'
  return `\${${DIAG_FN}(format=ICD10, ausgewaehlteInhalte_schluessel=${key})}`
}

export function slotToSchluessel(slot: DiagnoseSlot): DiagnoseSlotKey {
  return DIAGNOSE_SLOT_KEYS[slot - 1]!
}

export function schluesselToSlot(key: string | null | undefined): DiagnoseSlot | null {
  if (!key) return null
  const n = DIAGNOSE_SLOT_KEYS.indexOf(key as DiagnoseSlotKey)
  return n >= 0 ? ((n + 1) as DiagnoseSlot) : null
}

function normalizeSchluessel(raw: string): string {
  return raw.trim()
}

/** True if placeholder is a Diagnosen.ausgewaehlteDiagnosen(…) call. */
export function isDiagnosenAusgewaehltePlaceholder(placeholder: string): boolean {
  const inner = stripPlaceholder(placeholder)
  return /Diagnosen\.ausgewaehlteDiagnosen\s*\(/i.test(inner)
}

/**
 * Read `ausgewaehlteInhalte_schluessel=` from a Diagnosen placeholder.
 * Returns null if not a diagnosis placeholder or key missing.
 */
export function getDiagnoseSchluessel(placeholder: string): string | null {
  const inner = stripPlaceholder(placeholder)
  if (!/Diagnosen\.ausgewaehlteDiagnosen\s*\(/i.test(inner)) return null
  const m = /ausgewaehlteInhalte_schluessel\s*=\s*([^,)\s]+)/i.exec(inner)
  return m ? normalizeSchluessel(m[1]!) : null
}

/**
 * Rewrite (or create) a Diagnosen placeholder with the given slot key and format=ICD10.
 * Always rebuilds the canonical ICD10 form (avoids ambiguous format=Text (ICD10)|…).
 */
export function setDiagnoseSchluessel(_placeholder: string, slotKey: string): string {
  const key = normalizeSchluessel(slotKey)
  return diagnosePlaceholderIcd10(key || '01')
}

/** Clear dedicated slot → shared key `schluessel` (same diagnosis in all fields). */
export function clearDiagnoseSchluessel(placeholder: string): string {
  return setDiagnoseSchluessel(
    isDiagnosenAusgewaehltePlaceholder(placeholder)
      ? placeholder
      : diagnosePlaceholderIcd10('01'),
    'schluessel',
  )
}

export function diagnoseSlotLabel(slot: DiagnoseSlot): string {
  return `Diagnose ${slot}`
}

/** Whether tooltip looks auto-generated for a diagnose slot (safe to overwrite). */
export function isGenericDiagnoseTooltip(tooltip: string): boolean {
  const t = tooltip.trim()
  if (!t) return true
  return (
    /^Diagnose\s*[1-4]$/i.test(t) ||
    /^Diagnosenschlüssel$/i.test(t) ||
    /^Ausgewählte Diagnosen$/i.test(t)
  )
}

function stripPlaceholder(raw: string): string {
  const s = raw.trim()
  if (s.startsWith('${') && s.endsWith('}')) return s.slice(2, -1).trim()
  return s
}

/** First ICD token as written by T2 (`J45.99 G, F43.1 G` → `J45.99 G`). */
export function takeFirstIcdToken(raw: string): string {
  const part = raw.split(/[,;]+/).map((s) => s.trim()).find(Boolean)
  return part ?? ''
}

/**
 * T2 often dumps all selected codes into slot 01; slots 02–04 are already single.
 * For any dedicated slot field with multiple codes, keep only the first token.
 */
export function applyDiagnoseSlotFilter(fields: FormField[]): FormField[] {
  let changed = false
  const next = fields.map((f) => {
    const key = getDiagnoseSchluessel(f.placeholder ?? '')
    if (!key || !SLOT_KEY_SET.has(key)) return f
    if (parseIcdList(f.value).length <= 1) return f
    const first = takeFirstIcdToken(f.value)
    if (!first || first === f.value) return f
    changed = true
    return { ...f, value: first, richValue: undefined }
  })
  return changed ? next : fields
}

function trailingNameNumber(name: string): number {
  const m = /\s+(\d+)\s*$/.exec(name.trim())
  return m ? Number(m[1]) : 0
}

/**
 * Pair ICD slot fields (01–04) with Klartext text fields (Diagnosen / Diagnosen 2…).
 * Does not overwrite existing `icdKlartextFieldId` links.
 */
export function autoLinkIcdKlartextFields(fields: FormField[]): FormField[] {
  const icd = fields
    .filter(
      (f) =>
        f.type === 'text' &&
        schluesselToSlot(getDiagnoseSchluessel(f.placeholder ?? '')) != null,
    )
    .sort(
      (a, b) =>
        (schluesselToSlot(getDiagnoseSchluessel(a.placeholder ?? '')) ?? 0) -
        (schluesselToSlot(getDiagnoseSchluessel(b.placeholder ?? '')) ?? 0),
    )

  const usedTargets = new Set(
    fields.map((f) => f.icdKlartextFieldId).filter(Boolean) as string[],
  )

  const klar = fields
    .filter((f) => f.type === 'text')
    .filter((f) => !isDiagnosenAusgewaehltePlaceholder(f.placeholder ?? ''))
    .filter((f) => !icd.some((x) => x.id === f.id))
    .filter(
      (f) =>
        /diagnos/i.test(f.name) ||
        /diagnos/i.test(f.tooltip) ||
        /klartext/i.test(f.name) ||
        /klartext/i.test(f.tooltip),
    )
    .filter((f) => !usedTargets.has(f.id))
    .sort((a, b) => trailingNameNumber(a.name) - trailingNameNumber(b.name))

  if (!icd.length || !klar.length) return fields

  const links = new Map<string, string>()
  let ki = 0
  for (const src of icd) {
    if (src.icdKlartextFieldId) continue
    const target = klar[ki++]
    if (!target) break
    links.set(src.id, target.id)
  }
  if (!links.size) return fields
  return fields.map((f) =>
    links.has(f.id) ? { ...f, icdKlartextFieldId: links.get(f.id)! } : f,
  )
}

/** Apply slot filter, optional auto-link, then Klartext sync pipeline piece. */
export function prepareIcdFieldsAfterLoad(fields: FormField[]): FormField[] {
  return applyDiagnoseSlotFilter(autoLinkIcdKlartextFields(fields))
}
