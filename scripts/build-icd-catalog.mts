/**
 * Rebuild resources/icd10-gm.json from a full ICD-10-GM ClaML-derived dump.
 *
 * Source (ICD-10-GM 2026 metadata, derived from BfArM):
 *   https://raw.githubusercontent.com/politpatrick/icf-icd-mcp/main/data/icd10gm.json
 *
 * Official BfArM downloads (Nutzungsbedingungen beachten):
 *   https://www.bfarm.de/DE/Kodiersysteme/Services/Downloads/_verteilerseite.html
 *
 * Usage: npx tsx scripts/build-icd-catalog.mts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SOURCE =
  process.env.ICD_SOURCE_URL ??
  'https://raw.githubusercontent.com/politpatrick/icf-icd-mcp/main/data/icd10gm.json'

interface IcdEntry {
  code: string
  kind: string
  title: string
  parent?: string
  combined?: boolean
}

interface IcdDump {
  meta?: { classification?: string; version?: string; date?: string }
  codes: Record<string, IcdEntry>
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outPath = path.join(root, 'resources', 'icd10-gm.json')
const metaPath = path.join(root, 'resources', 'icd10-gm.meta.json')

async function main(): Promise<void> {
  console.log('Fetching', SOURCE)
  const res = await fetch(SOURCE)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
  const dump = (await res.json()) as IcdDump
  const codes = dump.codes
  if (!codes || typeof codes !== 'object') throw new Error('Unexpected dump shape')

  function fullTitle(entry: IcdEntry): string {
    return entry.combined && entry.parent && codes[entry.parent]
      ? `${fullTitle(codes[entry.parent]!)}: ${entry.title}`
      : entry.title
  }

  const out: Record<string, string> = {}
  for (const entry of Object.values(codes)) {
    if (entry.kind !== 'category') continue
    out[entry.code] = fullTitle(entry)
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(out))
  fs.writeFileSync(
    metaPath,
    JSON.stringify(
      {
        classification: dump.meta?.classification ?? 'ICD-10-GM',
        version: dump.meta?.version ?? null,
        date: dump.meta?.date ?? null,
        entryCount: Object.keys(out).length,
        builtAt: new Date().toISOString(),
        source: SOURCE,
      },
      null,
      2,
    ),
  )
  console.log(
    `Wrote ${Object.keys(out).length} categories → ${path.relative(root, outPath)} (${fs.statSync(outPath).size} bytes)`,
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
