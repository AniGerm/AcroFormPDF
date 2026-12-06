import { describe, expect, it } from 'vitest'
import { buildZip } from './zipStore'

describe('buildZip', () => {
  it('writes a readable ZIP with flat entries', async () => {
    const { execFileSync } = await import('node:child_process')
    const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'acro-zip-'))
    try {
      const zip = buildZip([
        { name: 'Barthelindex.pdf', data: Buffer.from('%PDF-1.7 test') },
        {
          name: 'Barthelindex_meta.json',
          data: Buffer.from('{"mapping":[]}\n', 'utf8'),
        },
      ])
      const zipPath = join(dir, 'out.zip')
      writeFileSync(zipPath, zip)
      const listing = execFileSync('unzip', ['-l', zipPath], { encoding: 'utf8' })
      expect(listing).toContain('Barthelindex.pdf')
      expect(listing).toContain('Barthelindex_meta.json')
      // Flat archive: entry names must not include directories (ignore path of the zip itself).
      const names = [...listing.matchAll(/^\s*\d+\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+(.+)$/gm)].map(
        (m) => m[1]!.trim(),
      )
      expect(names).toEqual(['Barthelindex.pdf', 'Barthelindex_meta.json'])
      execFileSync('unzip', ['-o', zipPath, '-d', dir])
      expect(readFileSync(join(dir, 'Barthelindex_meta.json'), 'utf8')).toBe('{"mapping":[]}\n')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
