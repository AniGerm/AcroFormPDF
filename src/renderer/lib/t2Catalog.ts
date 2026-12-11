/** Bundled T2med placeholder catalog for the Favorites tab. */

import type { FavoriteField } from '../../shared/types'
import { createFieldId } from '../../shared/types'

export type T2Section = 'Felder' | 'Funktionen' | 'bedingte Felder'

export interface T2CatalogEntry {
  /** Full T2 placeholder, e.g. `${Patient.nachname}` */
  name: string
  /** Clear German label, e.g. `Nachname` */
  label: string
  category: string
  section: T2Section
}

const TOKEN_MAP: Record<string, string> = {
  plz: 'PLZ',
  lanr: 'LANR',
  ik: 'IK',
  bsnr: 'BSNR',
  ktab: 'KTAB',
  vknr: 'VKNR',
  wop: 'WOP',
  icd: 'ICD',
  email: 'E-Mail',
  fax: 'Fax',
  ort: 'Ort',
  name: 'Name',
  titel: 'Titel',
  anrede: 'Anrede',
  vorname: 'Vorname',
  nachname: 'Nachname',
  strasse: 'Straße',
  hausnummer: 'Hausnummer',
  telefon: 'Telefon',
  geburtsdatum: 'Geburtsdatum',
  geschlecht: 'Geschlecht',
  nummer: 'Nummer',
  floskel: 'Floskel',
  briefstart: 'Briefstart',
  schlusssatz: 'Schlusssatz',
  vollstaendiger: 'Vollständiger',
  vollstaendige: 'Vollständige',
  staatsangehoerigkeit: 'Staatsangehörigkeit',
  geschaeftsstelle: 'Geschäftsstelle',
  namenszusatz: 'Namenszusatz',
  vorsatzwort: 'Vorsatzwort',
  hinweisadresse: 'Hinweis Adresse',
  zusatzadresse: 'Zusatz Adresse',
  telefonprivat: 'Telefon privat',
  telefonmobil: 'Telefon mobil',
  telefonnummern: 'Telefonnummern',
  aufnahmedatum: 'Aufnahme Datum',
  aufnahmeuhrzeit: 'Aufnahme Uhrzeit',
  versichertennummer: 'Versichertennummer',
  versichertenart: 'Versichertenart',
  kostentraegername: 'Kostenträgername',
  bedruckungsname: 'Bedruckungsname',
  aktuellesdatum: 'Aktuelles Datum',
  ausgewaehlteDiagnosen: 'Ausgewählte Diagnosen',
  ausgewaehlte: 'Ausgewählte',
  diagnosen: 'Diagnosen',
}

/** Strip `${…}` wrapper and optional `:Alias` suffix. */
export function techInner(placeholder: string): string {
  let s = placeholder.trim()
  if (s.startsWith('${') && s.endsWith('}')) s = s.slice(2, -1)
  const colon = s.indexOf(':')
  if (colon > 0 && !s.includes('(')) s = s.slice(0, colon)
  return s
}

/** Last property / function name from a technical path. */
export function techLeaf(inner: string): string {
  const path = inner.split('(')[0] ?? inner
  const parts = path.split('.')
  return parts[parts.length - 1] ?? path
}

function titleToken(raw: string): string {
  const key = raw.toLowerCase()
  if (TOKEN_MAP[key]) return TOKEN_MAP[key]!
  if (/^[A-Z0-9]+$/.test(raw) && raw.length <= 5) return raw
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

/** Build a clear German label from a technical path or full placeholder. */
export function toKlarname(placeholderOrPath: string): string {
  const inner = techInner(placeholderOrPath)
  let leaf = techLeaf(inner)
  // drop trailing empty () already stripped by techLeaf before '('
  const withArgs = inner.includes('(')
  if (withArgs) {
    const m = inner.match(/\.([A-Za-zÄÖÜäöü0-9_]+)\s*\(/)
    if (m) leaf = m[1]!
  }
  const parts = leaf
    .replace(/([a-zäöü0-9])([A-ZÄÖÜ])/g, '$1 $2')
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(titleToken)
  return parts.join(' ')
}

/** Display string: `Nachname{Patient.nachname}` */
export function catalogDisplayName(entry: Pick<T2CatalogEntry, 'label' | 'name'>): string {
  return `${entry.label}{${techInner(entry.name)}}`
}

function entry(
  category: string,
  section: T2Section,
  tech: string,
  label?: string,
): T2CatalogEntry {
  const name = tech.startsWith('${') ? tech : `\${${tech}}`
  return {
    name,
    label: label ?? toKlarname(name),
    category,
    section,
  }
}

function fields(category: string, techs: string[]): T2CatalogEntry[] {
  return techs.map((t) => entry(category, 'Felder', t))
}

function funcs(category: string, techs: string[]): T2CatalogEntry[] {
  return techs.map((t) => entry(category, 'Funktionen', t))
}

function conditional(category: string, techs: string[]): T2CatalogEntry[] {
  return techs.map((t) => entry(category, 'bedingte Felder', t))
}

/** Ordered catalog matching the T2med Platzhalterliste structure. */
export const T2_CATALOG: T2CatalogEntry[] = [
  // —— Patient ——
  ...fields('Patient', [
    'Patient.anrede',
    'Patient.titel',
    'Patient.vorname',
    'Patient.namenszusatz',
    'Patient.vorsatzwort',
    'Patient.nachname',
    'Patient.strasse',
    'Patient.hausnummer',
    'Patient.plz',
    'Patient.ort',
    'Patient.hinweisAdresse',
    'Patient.zusatzAdresse',
    'Patient.telefonPrivat',
    'Patient.telefonMobil',
    'Patient.fax',
    'Patient.geburtsdatum',
    'Patient.nummer',
    'Patient.geschlecht',
    'Patient.email',
  ]),
  ...funcs('Patient', [
    'Patient.derDie()',
    'Patient.desDer()',
    'Patient.demDer()',
    'Patient.denDie()',
    'Patient.derPatientDiePatientin()',
    'Patient.vollstaendigerName()',
    'Patient.plzOrt()',
    'Patient.strasseHausnummer()',
    'Patient.briefAnrede()',
    'Patient.bezeichnung()',
    'Patient.staatsangehoerigkeit(format=lang)',
    'Patient.desPatientenDerPatientin()',
    'Patient.demPatientenDerPatientin()',
    'Patient.denPatientenDiePatientin()',
    'Patient.lieberLiebe()',
    'Patient.werterWerte()',
    'Patient.herrFrau()',
    'Patient.herrnFrau()',
    'Patient.geschlechtZeichen(schrift=klein|gross)',
    'Patient.istMaennlich()',
    'Patient.istWeiblich()',
    'Patient.istUnbestimmt()',
    'Patient.telefonnummern()',
  ]),

  // —— Behandlungsfall ——
  ...conditional('Behandlungsfall', [
    'Behandlungsfall.aufnahmeDatum',
    'Behandlungsfall.aufnahmeUhrzeit',
    'Behandlungsfall.beschaeftigtAls',
    'Behandlungsfall.beschaeftigtBei',
    'Behandlungsfall.beschaeftigtSeit',
    'Behandlungsfall.unfalltag',
    'Behandlungsfall.unfallbetriebName',
  ]),
  ...fields('Behandlungsfall', [
    'Behandlungsfall.kostentraegername',
    'Behandlungsfall.versichertennummer',
    'Behandlungsfall.versichertenart',
  ]),
  ...funcs('Behandlungsfall', [
    'Behandlungsfall.unfallversicherungstraegerName()',
    'Behandlungsfall.unfallversicherungstraegerIK()',
    'Behandlungsfall.pflegekasseIK()',
    'Behandlungsfall.pflegekasseName()',
  ]),

  // —— Unfallversicherungstraeger ——
  ...fields('Unfallversicherungstraeger', [
    'Unfallversicherungstraeger.name',
    'Unfallversicherungstraeger.ik',
    'Unfallversicherungstraeger.geschaeftsstelle',
    'Unfallversicherungstraeger.strasse',
    'Unfallversicherungstraeger.hausnummer',
    'Unfallversicherungstraeger.plz',
    'Unfallversicherungstraeger.ort',
    'Unfallversicherungstraeger.telefon',
    'Unfallversicherungstraeger.fax',
  ]),

  // —— Arzt ——
  ...fields('Arzt', [
    'Arzt.name',
    'Arzt.lanr',
    'Arzt.strasse',
    'Arzt.hausnummer',
    'Arzt.plz',
    'Arzt.ort',
    'Arzt.telefon',
    'Arzt.email',
    'Arzt.fax',
  ]),
  ...funcs('Arzt', [
    'Arzt.facharztBezeichnung()',
    'Arzt.vollstaendigerName()',
  ]),

  // —— Behandlungsort ——
  ...fields('Behandlungsort', [
    'Behandlungsort.name',
    'Behandlungsort.bsnr',
    'Behandlungsort.plz',
    'Behandlungsort.ort',
    'Behandlungsort.strasse',
    'Behandlungsort.hausnummer',
    'Behandlungsort.telefon',
    'Behandlungsort.fax',
    'Behandlungsort.email',
  ]),
  ...funcs('Behandlungsort', [
    'Behandlungsort.plzOrt()',
    'Behandlungsort.strasseHausnummer()',
    'Behandlungsort.adressStempel():Stempel',
  ]),

  // —— Sonstiges ——
  ...funcs('Sonstiges', ['Sonstiges.aktuellesDatum()']),
  ...funcs('Diagnosen', [
    'Diagnosen.ausgewaehlteDiagnosen(format=ICD10, ausgewaehlteInhalte_schluessel=01)',
    'Diagnosen.ausgewaehlteDiagnosen(format=ICD10, ausgewaehlteInhalte_schluessel=02)',
    'Diagnosen.ausgewaehlteDiagnosen(format=ICD10, ausgewaehlteInhalte_schluessel=03)',
    'Diagnosen.ausgewaehlteDiagnosen(format=ICD10, ausgewaehlteInhalte_schluessel=04)',
    'Diagnosen.ausgewaehlteDiagnosen(format=ICD10, ausgewaehlteInhalte_schluessel=schluessel)',
  ]),

  // —— AdressierterArzt ——
  ...fields('AdressierterArzt', [
    'AdressierterArzt.anrede',
    'AdressierterArzt.titel',
    'AdressierterArzt.vorname',
    'AdressierterArzt.namenszusatz',
    'AdressierterArzt.nachname',
    'AdressierterArzt.lanr',
    'AdressierterArzt.plz',
    'AdressierterArzt.ort',
    'AdressierterArzt.strasse',
    'AdressierterArzt.hausnummer',
    'AdressierterArzt.telefon',
    'AdressierterArzt.fax',
    'AdressierterArzt.email',
    'AdressierterArzt.floskel',
    'AdressierterArzt.briefstart',
    'AdressierterArzt.schlusssatz',
  ]),
  ...funcs('AdressierterArzt', [
    'AdressierterArzt.plzOrt()',
    'AdressierterArzt.strasseHausnummer()',
    'AdressierterArzt.facharztBezeichnung()',
    'AdressierterArzt.vollstaendigerName()',
    'AdressierterArzt.vollstaendigeBriefAnrede()',
    'AdressierterArzt.bezeichnung()',
    'AdressierterArzt.derDie()',
    'AdressierterArzt.desDer()',
    'AdressierterArzt.demDer()',
    'AdressierterArzt.denDie()',
    'AdressierterArzt.lieberLiebe()',
    'AdressierterArzt.werterWerte()',
    'AdressierterArzt.herrFrau()',
    'AdressierterArzt.herrnFrau()',
  ]),

  // —— Hausarzt ——
  ...fields('Hausarzt', [
    'Hausarzt.anrede',
    'Hausarzt.titel',
    'Hausarzt.vorname',
    'Hausarzt.namenszusatz',
    'Hausarzt.nachname',
    'Hausarzt.lanr',
    'Hausarzt.plz',
    'Hausarzt.ort',
    'Hausarzt.strasse',
    'Hausarzt.hausnummer',
    'Hausarzt.telefon',
    'Hausarzt.fax',
    'Hausarzt.email',
    'Hausarzt.floskel',
    'Hausarzt.briefstart',
    'Hausarzt.schlusssatz',
  ]),
  ...funcs('Hausarzt', [
    'Hausarzt.plzOrt()',
    'Hausarzt.strasseHausnummer()',
    'Hausarzt.facharztBezeichnung()',
    'Hausarzt.vollstaendigerName()',
    'Hausarzt.vollstaendigeBriefAnrede()',
    'Hausarzt.bezeichnung()',
    'Hausarzt.derDie()',
    'Hausarzt.desDer()',
    'Hausarzt.demDer()',
    'Hausarzt.denDie()',
    'Hausarzt.lieberLiebe()',
    'Hausarzt.werterWerte()',
    'Hausarzt.herrFrau()',
    'Hausarzt.herrnFrau()',
  ]),

  // —— Kostentraeger ——
  ...fields('Kostentraeger', [
    'Kostentraeger.name',
    'Kostentraeger.ik',
    'Kostentraeger.ktab',
    'Kostentraeger.vknr',
    'Kostentraeger.fax',
    'Kostentraeger.email',
    'Kostentraeger.telefon',
    'Kostentraeger.strasse',
    'Kostentraeger.hausnummer',
    'Kostentraeger.plz',
    'Kostentraeger.ort',
    'Kostentraeger.wop',
  ]),
  ...funcs('Kostentraeger', [
    'Kostentraeger.bedruckungsname()',
    'Kostentraeger.plzOrt()',
    'Kostentraeger.strasseHausnummer()',
  ]),
]

export const T2_CATEGORY_ORDER = [
  'Patient',
  'Behandlungsfall',
  'Unfallversicherungstraeger',
  'Arzt',
  'Behandlungsort',
  'Sonstiges',
  'Diagnosen',
  'AdressierterArzt',
  'Hausarzt',
  'Kostentraeger',
] as const

export const T2_SECTION_ORDER: T2Section[] = ['Felder', 'bedingte Felder', 'Funktionen']

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
}

/** Simple fuzzy score; higher is better. 0 = no match. */
export function fuzzyScore(query: string, ...haystacks: string[]): number {
  const q = normalize(query.trim())
  if (!q) return 1
  const hay = normalize(haystacks.join(' '))
  if (!hay) return 0
  if (hay.includes(q)) return 100 + (hay.startsWith(q) ? 20 : 0)

  const tokens = q.split(/[\s.{}$()|,=]+/).filter((t) => t.length > 0)
  if (!tokens.length) return 0
  let hit = 0
  for (const t of tokens) {
    if (hay.includes(t)) hit += 10
    else {
      // subsequence match
      let hi = 0
      let ok = true
      for (const ch of t) {
        const idx = hay.indexOf(ch, hi)
        if (idx < 0) {
          ok = false
          break
        }
        hi = idx + 1
      }
      if (ok) hit += 3
      else return 0
    }
  }
  return hit
}

export function filterCatalog(
  query: string,
  catalog: T2CatalogEntry[] = T2_CATALOG,
): T2CatalogEntry[] {
  if (!query.trim()) return catalog
  return catalog
    .map((e) => ({
      e,
      s: fuzzyScore(query, e.label, e.name, e.category, e.section, catalogDisplayName(e)),
    }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.e.category.localeCompare(b.e.category))
    .map((x) => x.e)
}

export interface PlaceholderSuggestion {
  placeholder: string
  label: string
  source: 'favorite' | 'catalog'
  score: number
  /** Safe AcroForm field name (no dots), e.g. `Nachname Patient`. */
  fieldName: string
}

/** Strip characters that break T2med/AcroForm field names (esp. `.`). */
export function sanitizeFieldName(raw: string): string {
  return raw
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Human alias for a known T2 placeholder — preferred PDF field name.
 * Favorites first, then catalog (`Nachname Patient`).
 */
export function aliasFieldNameFromPlaceholder(
  placeholder: string,
  favorites: FavoriteField[] = [],
  catalog: T2CatalogEntry[] = T2_CATALOG,
): string | null {
  const raw = placeholder.trim()
  if (!raw) return null
  const inner = techInner(raw)

  for (const fav of favorites) {
    const ph = (fav.placeholder || '').trim()
    if (!ph) continue
    if (ph === raw || techInner(ph) === inner) {
      const alias = sanitizeFieldName(fav.label || fav.name || toKlarname(inner))
      return alias || null
    }
  }

  const entry = catalog.find((e) => e.name === raw || techInner(e.name) === inner)
  if (!entry) return null
  return sanitizeFieldName(`${entry.label} ${entry.category}`)
}

export function uniqueFieldName(base: string, existing: string[]): string {
  const clean = sanitizeFieldName(base) || 'Feld'
  if (!existing.includes(clean)) return clean
  let n = 2
  while (existing.includes(`${clean} ${n}`)) n++
  return `${clean} ${n}`
}

/**
 * Fuzzy suggestions for the field-tag (Platzhalter) input.
 * Favorites with a placeholder rank above catalog hits.
 */
export function suggestPlaceholders(
  query: string,
  favorites: FavoriteField[],
  opts?: { catalog?: T2CatalogEntry[]; limit?: number },
): PlaceholderSuggestion[] {
  const limit = opts?.limit ?? 12
  const catalog = opts?.catalog ?? T2_CATALOG
  const q = query.trim()
  const out: PlaceholderSuggestion[] = []
  const seen = new Set<string>()

  const push = (s: PlaceholderSuggestion) => {
    const key = s.placeholder.trim()
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push(s)
  }

  for (const fav of favorites) {
    const ph = (fav.placeholder || '').trim()
    if (!ph) continue
    const label = (fav.label || fav.tooltip || fav.name || techLeaf(techInner(ph))).trim()
    const fieldName = sanitizeFieldName(label) || sanitizeFieldName(toKlarname(ph))
    const base = q
      ? fuzzyScore(q, label, ph, fav.name, fav.tooltip ?? '', techInner(ph))
      : 40
    if (base <= 0) continue
    // Favorites win over equal catalog matches.
    push({ placeholder: ph, label, source: 'favorite', score: base + 50, fieldName })
  }

  for (const e of catalog) {
    const base = q
      ? fuzzyScore(q, e.label, e.name, e.category, catalogDisplayName(e), techInner(e.name))
      : e.section === 'Felder'
        ? 8
        : 2
    if (base <= 0) continue
    push({
      placeholder: e.name,
      label: e.label,
      source: 'catalog',
      score: base,
      fieldName: sanitizeFieldName(`${e.label} ${e.category}`),
    })
  }

  return out.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, limit)
}

export interface T2CatalogGroup {
  category: string
  section: T2Section
  entries: T2CatalogEntry[]
}

/** Group filtered entries preserving PDF category/section order. */
/** Map a catalog entry to a placeable favorite template. */
export function catalogEntryToFavorite(entry: T2CatalogEntry): FavoriteField {
  return {
    id: createFieldId(),
    name: entry.label,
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
    required: false,
    tooltip: entry.label,
    placeholder: entry.name,
    format: 'none',
    label: entry.label,
  }
}

export function groupCatalog(entries: T2CatalogEntry[]): T2CatalogGroup[] {
  const byKey = new Map<string, T2CatalogEntry[]>()
  for (const e of entries) {
    const key = `${e.category}\0${e.section}`
    const list = byKey.get(key) ?? []
    list.push(e)
    byKey.set(key, list)
  }
  const groups: T2CatalogGroup[] = []
  for (const category of T2_CATEGORY_ORDER) {
    for (const section of T2_SECTION_ORDER) {
      const list = byKey.get(`${category}\0${section}`)
      if (list?.length) groups.push({ category, section, entries: list })
    }
  }
  // any unexpected categories
  for (const [key, list] of byKey) {
    const [category, section] = key.split('\0') as [string, T2Section]
    if (!T2_CATEGORY_ORDER.includes(category as (typeof T2_CATEGORY_ORDER)[number])) {
      groups.push({ category, section, entries: list })
    }
  }
  return groups
}
