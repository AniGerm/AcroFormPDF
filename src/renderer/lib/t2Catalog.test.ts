import { describe, expect, it } from 'vitest'
import {
  T2_CATALOG,
  catalogDisplayName,
  catalogEntryToFavorite,
  filterCatalog,
  groupCatalog,
  techInner,
  toKlarname,
} from './t2Catalog'

describe('toKlarname', () => {
  it('bildet Klarnamen aus Feldpfaden', () => {
    expect(toKlarname('Patient.nachname')).toBe('Nachname')
    expect(toKlarname('${Patient.vorname}')).toBe('Vorname')
    expect(toKlarname('Patient.plz')).toBe('PLZ')
    expect(toKlarname('Arzt.lanr')).toBe('LANR')
  })

  it('bildet Klarnamen aus Funktionen', () => {
    expect(toKlarname('Patient.vollstaendigerName()')).toBe('Vollständiger Name')
    expect(toKlarname('${Patient.plzOrt()}')).toBe('PLZ Ort')
    expect(toKlarname('Patient.strasseHausnummer()')).toBe('Straße Hausnummer')
  })
})

describe('T2_CATALOG', () => {
  it('enthält Kernfelder und Funktionen mit eindeutigen Namen', () => {
    const names = T2_CATALOG.map((e) => e.name)
    expect(names).toContain('${Patient.nachname}')
    expect(names).toContain('${Patient.vollstaendigerName()}')
    expect(names).toContain('${Behandlungsfall.aufnahmeDatum}')
    expect(new Set(names).size).toBe(names.length)
  })

  it('Anzeige folgt Klarname{tech}', () => {
    const e = T2_CATALOG.find((x) => x.name === '${Patient.nachname}')!
    expect(catalogDisplayName(e)).toBe('Nachname{Patient.nachname}')
    expect(techInner(e.name)).toBe('Patient.nachname')
  })

  it('Fuzzy-Suche findet Nachname und gruppiert Abschnitte', () => {
    const hits = filterCatalog('nachname')
    expect(hits.some((h) => h.name.includes('Patient.nachname'))).toBe(true)
    const groups = groupCatalog(hits)
    expect(groups.length).toBeGreaterThan(0)
    expect(groups.some((g) => g.category === 'Patient')).toBe(true)
  })

  it('catalogEntryToFavorite setzt Tag und Tooltip', () => {
    const e = T2_CATALOG.find((x) => x.name === '${Patient.nachname}')!
    const fav = catalogEntryToFavorite(e)
    expect(fav.name).toBe('Nachname')
    expect(fav.placeholder).toBe('${Patient.nachname}')
    expect(fav.label).toBe('Nachname')
    expect(fav.tooltip).toBe('Nachname')
    expect(fav.type).toBe('text')
  })
})
