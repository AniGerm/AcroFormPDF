import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type FavoriteField,
} from '../shared/types'
import type { IcdCatalogEntry, IcdOverridesMap } from '../shared/icd'

const SETTINGS_FILE = 'settings.json'
const FAVORITES_FILE = 'favorites.json'
const ICD_OVERRIDES_FILE = 'icd-catalog-overrides.json'

function userDataPath(filename: string): string {
  return path.join(app.getPath('userData'), filename)
}

function readJson<T>(file: string, fallback: T): T {
  try {
    if (!fs.existsSync(file)) return fallback
    const raw = fs.readFileSync(file, 'utf8')
    return { ...fallback, ...JSON.parse(raw) } as T
  } catch {
    return fallback
  }
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8')
}

export function loadSettings(): AppSettings {
  const settings = readJson(userDataPath(SETTINGS_FILE), { ...DEFAULT_SETTINGS })
  // Older builds used ".json" / ".meta.json"; T2med export uses "Name_meta.json".
  if (
    settings.t2MetaSuffix === '.json' ||
    settings.t2MetaSuffix === '.meta.json' ||
    settings.t2MetaSuffix === '.Meta.JSON'
  ) {
    settings.t2MetaSuffix = '_meta.json'
  }
  if (!settings.t2MetaSuffix) settings.t2MetaSuffix = DEFAULT_SETTINGS.t2MetaSuffix
  if (typeof settings.showFieldHints !== 'boolean') {
    settings.showFieldHints = DEFAULT_SETTINGS.showFieldHints
  }
  if (!Array.isArray(settings.recentPdfPaths)) {
    settings.recentPdfPaths = []
  }
  return settings
}

const MAX_RECENT_PDFS = 12

export function recordRecentPdfPaths(paths: string[]): AppSettings {
  const settings = loadSettings()
  let recent = settings.recentPdfPaths
  for (const p of paths) {
    if (!p || !p.toLowerCase().endsWith('.pdf')) continue
    recent = [p, ...recent.filter((x) => x !== p)]
  }
  settings.recentPdfPaths = recent.slice(0, MAX_RECENT_PDFS)
  return saveSettings(settings)
}

export function saveSettings(settings: AppSettings): AppSettings {
  writeJson(userDataPath(SETTINGS_FILE), settings)
  return settings
}

export function loadFavorites(): FavoriteField[] {
  try {
    const file = userDataPath(FAVORITES_FILE)
    if (!fs.existsSync(file)) return []
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
    if (!Array.isArray(raw)) return []
    return raw as FavoriteField[]
  } catch {
    return []
  }
}

export function saveFavorites(favorites: FavoriteField[]): FavoriteField[] {
  writeJson(userDataPath(FAVORITES_FILE), favorites)
  return favorites
}

function icdSeedPath(): string | null {
  const candidates = [
    path.join(process.resourcesPath, 'resources', 'icd10-gm.json'),
    path.join(process.resourcesPath, 'icd10-gm.json'),
    path.join(__dirname, '../../resources/icd10-gm.json'),
    path.join(app.getAppPath(), 'resources/icd10-gm.json'),
  ]
  for (const c of candidates) {
    if (fs.existsSync(c)) return c
  }
  return null
}

function loadIcdSeed(): Record<string, string> {
  const file = icdSeedPath()
  if (!file) return {}
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, string> = {}
    for (const [code, label] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof label === 'string' && code.trim()) out[code.trim().toUpperCase()] = label
    }
    return out
  } catch {
    return {}
  }
}

export function loadIcdOverrides(): IcdOverridesMap {
  try {
    const file = userDataPath(ICD_OVERRIDES_FILE)
    if (!fs.existsSync(file)) return {}
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: IcdOverridesMap = {}
    for (const [code, entry] of Object.entries(raw as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue
      const label = (entry as { label?: unknown }).label
      if (typeof label !== 'string' || !label.trim()) continue
      const key = code.trim().toUpperCase()
      if (!key) continue
      out[key] = {
        label: label.trim(),
        custom: Boolean((entry as { custom?: unknown }).custom),
      }
    }
    return out
  } catch {
    return {}
  }
}

function saveIcdOverrides(map: IcdOverridesMap): IcdOverridesMap {
  writeJson(userDataPath(ICD_OVERRIDES_FILE), map)
  return map
}

/** Merged seed + user overrides for UI and Klartext lookup. */
export function getIcdCatalog(): IcdCatalogEntry[] {
  const seed = loadIcdSeed()
  const overrides = loadIcdOverrides()
  const codes = new Set([...Object.keys(seed), ...Object.keys(overrides)])
  const entries: IcdCatalogEntry[] = []
  for (const code of codes) {
    const ov = overrides[code]
    if (ov) {
      entries.push({
        code,
        label: ov.label,
        custom: ov.custom || !(code in seed),
        overridden: !ov.custom && code in seed,
      })
    } else {
      entries.push({ code, label: seed[code]! })
    }
  }
  entries.sort((a, b) => a.code.localeCompare(b.code, 'de'))
  return entries
}

export function saveIcdOverride(code: string, label: string): IcdCatalogEntry[] {
  const key = code.trim().toUpperCase()
  const trimmed = label.trim()
  if (!key || !trimmed) return getIcdCatalog()
  const seed = loadIcdSeed()
  const map = loadIcdOverrides()
  const inSeed = key in seed
  if (inSeed && seed[key] === trimmed) {
    delete map[key]
  } else {
    map[key] = { label: trimmed, custom: !inSeed }
  }
  saveIcdOverrides(map)
  return getIcdCatalog()
}

export function deleteIcdOverride(code: string): IcdCatalogEntry[] {
  const key = code.trim().toUpperCase()
  const map = loadIcdOverrides()
  if (key in map) {
    delete map[key]
    saveIcdOverrides(map)
  }
  return getIcdCatalog()
}

export function addIcdEntry(code: string, label: string): IcdCatalogEntry[] {
  const key = code.trim().toUpperCase()
  const trimmed = label.trim()
  if (!key || !trimmed) return getIcdCatalog()
  const seed = loadIcdSeed()
  const map = loadIcdOverrides()
  map[key] = { label: trimmed, custom: !(key in seed) }
  saveIcdOverrides(map)
  return getIcdCatalog()
}
