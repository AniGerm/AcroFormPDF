import { describe, expect, it } from 'vitest'
import { createFillDemo } from './demoForm'
import { extractFields } from './formIo'

describe('Befüllen-Demo', () => {
  it('liefert PDF mit allen Demo-Feldern', async () => {
    const demo = await createFillDemo()
    expect(demo.name).toContain('Demo')
    expect(demo.fields.some((f) => f.name === 'patient_name')).toBe(true)
    expect(demo.fields.some((f) => f.name === 'summe' && f.calculateOp === 'SUM')).toBe(true)
    const extracted = await extractFields(demo.data)
    expect(extracted.map((f) => f.name).sort()).toEqual(
      [
        'arzt_sig',
        'betrag_a',
        'betrag_b',
        'einwilligung',
        'geschlecht_m',
        'geschlecht_w',
        'patient_name',
        'summe',
        'versicherung',
      ].sort(),
    )
  })
})
