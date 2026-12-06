import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { collectPdfPathsFromArgv } from './cliArgs'

describe('collectPdfPathsFromArgv', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
    dirs.length = 0
  })

  it('picks PDF paths and file:// URLs, ignores electron args', () => {
    const dir = mkdtempSync(join(tmpdir(), 'acro-argv-'))
    dirs.push(dir)
    const pdf = join(dir, 'Formular.pdf')
    writeFileSync(pdf, '%PDF-1.4')
    const spaced = join(dir, 'Mein Formular.pdf')
    writeFileSync(spaced, '%PDF-1.4')

    const paths = collectPdfPathsFromArgv([
      '/opt/AcroFormPDF/acroform-pdf',
      '--no-sandbox',
      pdf,
      pathToFileURL(spaced).href,
      '/tmp/missing.pdf',
      'not-a-pdf.txt',
    ])
    expect(paths).toEqual([pdf, spaced])
  })
})
