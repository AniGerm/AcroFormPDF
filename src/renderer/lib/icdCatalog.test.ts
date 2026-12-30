import { describe, expect, it } from 'vitest'
import { DEFAULT_FIELD, type FormField } from '../../shared/types'
import {
  catalogToLabelMap,
  looksLikeIcdField,
  normalizeIcdCode,
  parseIcdList,
  resolveIcdKlartext,
  resolveIcdLabel,
  syncIcdKlartexte,
} from './icdCatalog'
import type { IcdCatalogEntry } from '../../shared/icd'

function field(
  partial: Partial<FormField> & Pick<FormField, 'id' | 'name'>,
): FormField {
  return {
    ...DEFAULT_FIELD,
    type: 'text',
    pageIndex: 0,
    rect: { x: 0, y: 0, width: 100, height: 20 },
    ...partial,
  }
}

const CATALOG: Record<string, string> = {
  'F06.3': 'Organische affektive Störungen',
  'R52.2': 'Sonstiger chronischer Schmerz',
  'F43.1': 'Posttraumatische Belastungsstörung',
  'J45.99': 'Sonstiges Asthma bronchiale',
}

describe('normalizeIcdCode', () => {
  it('strips trailing safety letter with space', () => {
    expect(normalizeIcdCode('F06.3 G')).toBe('F06.3')
    expect(normalizeIcdCode('R52.2 V')).toBe('R52.2')
    expect(normalizeIcdCode('  f06.3 g  ')).toBe('F06.3')
  })

  it('strips glued safety letter', () => {
    expect(normalizeIcdCode('F06.3G')).toBe('F06.3')
  })

  it('keeps bare codes', () => {
    expect(normalizeIcdCode('J45.99')).toBe('J45.99')
    expect(normalizeIcdCode('I10')).toBe('I10')
  })
})

describe('parseIcdList', () => {
  it('parses comma-separated T2 codes', () => {
    expect(parseIcdList('F06.3 G, R52.2 G, F43.1 G, J45.99 G')).toEqual([
      'F06.3',
      'R52.2',
      'F43.1',
      'J45.99',
    ])
  })

  it('handles empty and duplicates', () => {
    expect(parseIcdList('')).toEqual([])
    expect(parseIcdList('F06.3 G; F06.3 G')).toEqual(['F06.3'])
  })
})

describe('resolveIcdLabel / Klartext', () => {
  it('looks up labels and joins multiple', () => {
    expect(resolveIcdLabel('F06.3 G', CATALOG)).toBe('Organische affektive Störungen')
    expect(resolveIcdKlartext('F06.3 G, R52.2 G', CATALOG)).toBe(
      'Organische affektive Störungen, Sonstiger chronischer Schmerz',
    )
  })

  it('honors override map over missing seed', () => {
    const entries: IcdCatalogEntry[] = [
      { code: 'Z99.9', label: 'Praxis-Sondercode', custom: true },
      { code: 'F06.3', label: 'Umbenannt', overridden: true },
    ]
    const map = catalogToLabelMap(entries)
    expect(resolveIcdLabel('Z99.9', map)).toBe('Praxis-Sondercode')
    expect(resolveIcdLabel('F06.3 G', map)).toBe('Umbenannt')
  })
})

describe('syncIcdKlartexte', () => {
  it('writes Klartext into linked field from ICD value', () => {
    const icd = field({
      id: 'icd1',
      name: 'DiagnoseICD',
      placeholder: '${Diagnosen.ausgewaehlteDiagnosen}',
      value: 'F06.3 G',
      icdKlartextFieldId: 'klar1',
    })
    const klar = field({ id: 'klar1', name: 'DiagnoseKlartext', value: '' })
    const out = syncIcdKlartexte([icd, klar], CATALOG)
    expect(out.find((f) => f.id === 'klar1')?.value).toBe('Organische affektive Störungen')
  })

  it('joins multiple codes in one ICD field', () => {
    const icd = field({
      id: 'icd1',
      name: 'ICD',
      value: 'F06.3 G, J45.99 G',
      icdKlartextFieldId: 'klar1',
    })
    const klar = field({ id: 'klar1', name: 'Klar', value: 'alt' })
    const out = syncIcdKlartexte([icd, klar], CATALOG)
    expect(out.find((f) => f.id === 'klar1')?.value).toBe(
      'Organische affektive Störungen, Sonstiges Asthma bronchiale',
    )
  })

  it('sets icdKlartextFieldId link and syncs (UI-smoke path)', () => {
    let fields = [
      field({
        id: 'icd1',
        name: 'ICD',
        placeholder: '${Diagnosen.ausgewaehlteDiagnosen}',
        value: 'F43.1 G',
      }),
      field({ id: 'klar1', name: 'Klartext', value: '' }),
    ]
    expect(looksLikeIcdField(fields[0]!)).toBe(true)
    fields = fields.map((f) =>
      f.id === 'icd1' ? { ...f, icdKlartextFieldId: 'klar1' } : f,
    )
    expect(fields[0]!.icdKlartextFieldId).toBe('klar1')
    fields = syncIcdKlartexte(fields, CATALOG)
    expect(fields.find((f) => f.id === 'klar1')?.value).toBe(
      'Posttraumatische Belastungsstörung',
    )
  })

  it('leaves Klartext unchanged when the catalog is still empty', () => {
    const icd = field({
      id: 'icd1',
      name: 'ICD',
      value: 'F06.3 G',
      icdKlartextFieldId: 'klar1',
    })
    const klar = field({ id: 'klar1', name: 'Klar', value: 'gespeichert' })
    const out = syncIcdKlartexte([icd, klar], {})
    expect(out.find((f) => f.id === 'klar1')?.value).toBe('gespeichert')
  })
})
