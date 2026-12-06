import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** True for paths that are the Electron/runtime entry, not a user document. */
function isRuntimeArg(arg: string): boolean {
  const base = path.basename(arg).toLowerCase()
  if (base === 'electron' || base === 'electron.exe') return true
  if (base === 'acroform-pdf' || base === 'acroform-pdf.exe') return true
  if (/\.(asar|js|mjs|cjs|json)$/i.test(arg)) return true
  if (/[/\\]node_modules[/\\]electron[/\\]/i.test(arg)) return true
  if (/[/\\]dist-electron[/\\]/i.test(arg)) return true
  return false
}

/**
 * Collect PDF paths from argv / desktop `%U` / `file://` URLs.
 * Skips Electron switches and the app binary itself.
 */
export function collectPdfPathsFromArgv(argv: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of argv) {
    if (!raw || raw === '.' || raw.startsWith('-')) continue
    let p = raw.trim()
    if (/^file:/i.test(p)) {
      try {
        p = fileURLToPath(p)
      } catch {
        continue
      }
    }
    // Decode occasional URI-encoded local paths from file managers.
    try {
      if (/%[0-9A-Fa-f]{2}/.test(p)) p = decodeURIComponent(p)
    } catch {
      /* keep raw */
    }
    if (isRuntimeArg(p)) continue
    if (!/\.pdf$/i.test(p)) continue
    const resolved = path.resolve(p)
    if (seen.has(resolved)) continue
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) continue
    seen.add(resolved)
    out.push(resolved)
  }
  return out
}
