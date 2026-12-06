import { describe, expect, it } from 'vitest'
import { StandardFonts } from 'pdf-lib'
import {
  htmlToPlain,
  htmlToRuns,
  normalizeTextStyle,
  plainToHtml,
  resolveStandardFont,
} from './textStyle'

describe('textStyle', () => {
  it('maps bold/italic to standard fonts', () => {
    expect(
      resolveStandardFont(normalizeTextStyle({ fontFamily: 'Helvetica', fontBold: true })),
    ).toBe(StandardFonts.HelveticaBold)
    expect(
      resolveStandardFont(
        normalizeTextStyle({ fontFamily: 'Times-Bold', fontItalic: true }),
      ),
    ).toBe(StandardFonts.TimesRomanBoldItalic)
  })

  it('roundtrips plain ↔ html', () => {
    expect(htmlToPlain(plainToHtml('A < B\nC'))).toBe('A < B\nC')
  })

  it('parses simple rich runs', () => {
    const runs = htmlToRuns('Hello <b>World</b> <i>x</i>', 11)
    expect(runs.some((r) => r.text === 'World' && r.bold)).toBe(true)
    expect(runs.some((r) => r.text === 'x' && r.italic)).toBe(true)
  })
})
