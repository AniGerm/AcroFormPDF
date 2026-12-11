import { describe, expect, it } from 'vitest'
import { DEFAULT_FIELD, type FormField } from '../../shared/types'
import {
  applyDiagnoseSlotFilter,
  autoLinkIcdKlartextFields,
  clearDiagnoseSchluessel,
  diagnosePlaceholderIcd10,
  diagnoseSlotLabel,
  getDiagnoseSchluessel,
  isDiagnosenAusgewaehltePlaceholder,
  isGenericDiagnoseTooltip,
  prepareIcdFieldsAfterLoad,
  schluesselToSlot,
  setDiagnoseSchluessel,
  slotToSchluessel,
  takeFirstIcdToken,
} from './t2Diagnosen'
import { syncIcdKlartexte } from './icdCatalog'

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

describe('diagnosePlaceholderIcd10', () => {
  it('builds format=ICD10 with slot key', () => {
    expect(diagnosePlaceholderIcd10('01')).toBe(
      '${Diagnosen.ausgewaehlteDiagnosen(format=ICD10, ausgewaehlteInhalte_schluessel=01)}',
    )
    expect(diagnosePlaceholderIcd10('04')).toContain('schluessel=04')
  })
})

describe('getDiagnoseSchluessel / setDiagnoseSchluessel', () => {
  it('reads key from legacy multi-format placeholder', () => {
    const p =
      '${Diagnosen.ausgewaehlteDiagnosen(format=Text (ICD10)|ICD10|Text, ausgewaehlteInhalte_schluessel=schluessel)}'
    expect(isDiagnosenAusgewaehltePlaceholder(p)).toBe(true)
    expect(getDiagnoseSchluessel(p)).toBe('schluessel')
  })

  it('rewrites key and forces format=ICD10', () => {
    const p =
      '${Diagnosen.ausgewaehlteDiagnosen(format=Text (ICD10)|ICD10|Text, ausgewaehlteInhalte_schluessel=schluessel)}'
    const next = setDiagnoseSchluessel(p, '02')
    expect(next).toBe(
      '${Diagnosen.ausgewaehlteDiagnosen(format=ICD10, ausgewaehlteInhalte_schluessel=02)}',
    )
    expect(getDiagnoseSchluessel(next)).toBe('02')
    expect(schluesselToSlot(getDiagnoseSchluessel(next))).toBe(2)
  })

  it('creates placeholder when field had none', () => {
    expect(setDiagnoseSchluessel('', '03')).toBe(diagnosePlaceholderIcd10('03'))
    expect(setDiagnoseSchluessel('${Patient.nachname}', '01')).toBe(
      diagnosePlaceholderIcd10('01'),
    )
  })

  it('clearDiagnoseSchluessel restores shared key', () => {
    const p = clearDiagnoseSchluessel(diagnosePlaceholderIcd10('01'))
    expect(getDiagnoseSchluessel(p)).toBe('schluessel')
    expect(schluesselToSlot(getDiagnoseSchluessel(p))).toBeNull()
  })
})

describe('slot helpers', () => {
  it('maps 1–4 ↔ 01–04', () => {
    expect(slotToSchluessel(1)).toBe('01')
    expect(slotToSchluessel(4)).toBe('04')
    expect(schluesselToSlot('01')).toBe(1)
    expect(schluesselToSlot('schluessel')).toBeNull()
    expect(diagnoseSlotLabel(3)).toBe('Diagnose 3')
  })

  it('detects generic tooltips', () => {
    expect(isGenericDiagnoseTooltip('')).toBe(true)
    expect(isGenericDiagnoseTooltip('Diagnose 2')).toBe(true)
    expect(isGenericDiagnoseTooltip('Diagnosenschlüssel')).toBe(true)
    expect(isGenericDiagnoseTooltip('Hauptdiagnose Reha')).toBe(false)
  })
})

describe('applyDiagnoseSlotFilter / Klartext after T2 fill', () => {
  const catalog = {
    'J45.99': 'Sonstiges Asthma bronchiale',
    'F43.1': 'Posttraumatische Belastungsstörung',
    'R52.2': 'Sonstiger chronischer Schmerz',
    'F06.3': 'Organische affektive Störungen',
  }

  it('takes first ICD token from multi-value slot 01 (T2 dump)', () => {
    expect(takeFirstIcdToken('J45.99 G, F43.1 G, R52.2 G, F06.3 G')).toBe('J45.99 G')
    const fields = [
      field({
        id: 'icd1',
        name: 'Ausgewählte Diagnosen Diagnosen 5',
        placeholder: diagnosePlaceholderIcd10('01'),
        value: 'J45.99 G, F43.1 G, R52.2 G, F06.3 G',
      }),
      field({
        id: 'icd2',
        name: 'Ausgewählte Diagnosen Diagnosen 6',
        placeholder: diagnosePlaceholderIcd10('02'),
        value: 'F43.1 G',
      }),
    ]
    const filtered = applyDiagnoseSlotFilter(fields)
    expect(filtered.find((f) => f.id === 'icd1')?.value).toBe('J45.99 G')
    expect(filtered.find((f) => f.id === 'icd2')?.value).toBe('F43.1 G')
  })

  it('auto-links Diagnosen Klartext fields and syncs labels', () => {
    let fields = [
      field({ id: 'k1', name: 'Ausgewählte Diagnosen Diagnosen', value: '' }),
      field({ id: 'k2', name: 'Ausgewählte Diagnosen Diagnosen 2', value: '' }),
      field({ id: 'k3', name: 'Ausgewählte Diagnosen Diagnosen 3', value: '' }),
      field({ id: 'k4', name: 'Ausgewählte Diagnosen Diagnosen 4', value: '' }),
      field({
        id: 'i1',
        name: 'Ausgewählte Diagnosen Diagnosen 5',
        placeholder: diagnosePlaceholderIcd10('01'),
        value: 'J45.99 G, F43.1 G, R52.2 G, F06.3 G',
      }),
      field({
        id: 'i2',
        name: 'Ausgewählte Diagnosen Diagnosen 6',
        placeholder: diagnosePlaceholderIcd10('02'),
        value: 'F43.1 G',
      }),
      field({
        id: 'i3',
        name: 'Ausgewählte Diagnosen Diagnosen 7',
        placeholder: diagnosePlaceholderIcd10('03'),
        value: 'R52.2 G',
      }),
      field({
        id: 'i4',
        name: 'Ausgewählte Diagnosen Diagnosen 8',
        placeholder: diagnosePlaceholderIcd10('04'),
        value: 'F06.3 G',
      }),
    ]
    fields = prepareIcdFieldsAfterLoad(fields)
    expect(fields.find((f) => f.id === 'i1')?.icdKlartextFieldId).toBe('k1')
    expect(fields.find((f) => f.id === 'i2')?.icdKlartextFieldId).toBe('k2')
    expect(fields.find((f) => f.id === 'i1')?.value).toBe('J45.99 G')
    fields = syncIcdKlartexte(fields, catalog)
    expect(fields.find((f) => f.id === 'k1')?.value).toBe('Sonstiges Asthma bronchiale')
    expect(fields.find((f) => f.id === 'k2')?.value).toBe(
      'Posttraumatische Belastungsstörung',
    )
    expect(fields.find((f) => f.id === 'k3')?.value).toBe('Sonstiger chronischer Schmerz')
    expect(fields.find((f) => f.id === 'k4')?.value).toBe('Organische affektive Störungen')
  })

  it('autoLink does not overwrite existing links', () => {
    const fields = autoLinkIcdKlartextFields([
      field({ id: 'k1', name: 'Ausgewählte Diagnosen Diagnosen', value: '' }),
      field({ id: 'k2', name: 'Ausgewählte Diagnosen Diagnosen 2', value: '' }),
      field({
        id: 'i1',
        name: 'Ausgewählte Diagnosen Diagnosen 5',
        placeholder: diagnosePlaceholderIcd10('01'),
        value: 'J45.99 G',
        icdKlartextFieldId: 'k2',
      }),
    ])
    expect(fields.find((f) => f.id === 'i1')?.icdKlartextFieldId).toBe('k2')
  })
})
