import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type FavoriteField,
} from '../shared/types'

const SETTINGS_FILE = 'settings.json'
const FAVORITES_FILE = 'favorites.json'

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
