import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import https from 'node:https'
import http from 'node:http'
import type { UpdateStatus } from '../shared/types'

const DEFAULT_REPO = 'AniGerm/AcroFormPDF'

let githubRepo = DEFAULT_REPO
let state: UpdateStatus = idleStatus()
let downloadedPath: string | null = null

function idleStatus(): UpdateStatus {
  return {
    phase: 'idle',
    currentVersion: app.getVersion(),
    latestVersion: null,
    available: false,
    downloadPercent: 0,
    message: null,
    error: null,
    assetName: null,
    assetUrl: null,
  }
}

export function getUpdateStatus(): UpdateStatus {
  return { ...state, currentVersion: app.getVersion() }
}

export function setGithubRepo(repo: string): void {
  const cleaned = repo.trim().replace(/^\/+|\/+$/g, '')
  if ((cleaned.match(/\//g) || []).length !== 1) {
    throw new Error('github_repo muss die Form owner/name haben')
  }
  githubRepo = cleaned
}

function parseVersion(value: string): number[] {
  const parts = value.replace(/^[vV]/, '').split('.')
  return parts.map((p) => {
    const m = /^(\d+)/.exec(p)
    return m ? Number(m[1]) : 0
  })
}

export function isVersionNewer(remote: string, local: string): boolean {
  const left = parseVersion(remote)
  const right = parseVersion(local)
  const width = Math.max(left.length, right.length)
  while (left.length < width) left.push(0)
  while (right.length < width) right.push(0)
  for (let i = 0; i < width; i++) {
    if (left[i] > right[i]) return true
    if (left[i] < right[i]) return false
  }
  return false
}

function fetchJson(url: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http
    const req = lib.get(
      url,
      {
        headers: {
          'User-Agent': 'AcroFormPDF',
          Accept: 'application/vnd.github+json',
        },
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve(fetchJson(res.headers.location))
          return
        }
        if (res.statusCode !== 200) {
          reject(new Error(`GitHub API: HTTP ${res.statusCode}`))
          res.resume()
          return
        }
        const chunks: Buffer[] = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch (e) {
            reject(e)
          }
        })
      },
    )
    req.on('error', reject)
  })
}

function downloadFile(
  url: string,
  dest: string,
  onProgress: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http
    const file = fs.createWriteStream(dest)
    const req = lib.get(
      url,
      {
        headers: { 'User-Agent': 'AcroFormPDF', Accept: 'application/octet-stream' },
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close()
          fs.unlinkSync(dest)
          downloadFile(res.headers.location, dest, onProgress).then(resolve, reject)
          return
        }
        if (res.statusCode !== 200) {
          reject(new Error(`Download fehlgeschlagen: HTTP ${res.statusCode}`))
          res.resume()
          return
        }
        const total = Number(res.headers['content-length'] || 0)
        let received = 0
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          if (total > 0) onProgress(Math.round((received / total) * 100))
        })
        res.pipe(file)
        file.on('finish', () => file.close(() => resolve()))
      },
    )
    req.on('error', (err) => {
      file.close()
      try {
        fs.unlinkSync(dest)
      } catch {
        /* ignore */
      }
      reject(err)
    })
  })
}

interface GhAsset {
  name: string
  browser_download_url: string
  size: number
}

interface GhRelease {
  tag_name: string
  assets: GhAsset[]
}

function pickAsset(assets: GhAsset[]): GhAsset | null {
  if (process.platform === 'win32') {
    return (
      assets.find((a) => /Setup.*\.exe$/i.test(a.name)) ||
      assets.find((a) => /\.exe$/i.test(a.name)) ||
      null
    )
  }
  return (
    assets.find((a) => /AcroForm-PDF-.*\.deb$/i.test(a.name)) ||
    assets.find((a) => /\.deb$/i.test(a.name)) ||
    null
  )
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  state = {
    ...idleStatus(),
    phase: 'checking',
    message: 'Prüfe GitHub-Releases…',
  }
  try {
    const data = (await fetchJson(
      `https://api.github.com/repos/${githubRepo}/releases/latest`,
    )) as GhRelease
    const version = data.tag_name.replace(/^[vV]/, '')
    const asset = pickAsset(data.assets || [])
    const available = isVersionNewer(version, app.getVersion())
    state = {
      phase: available ? 'available' : 'idle',
      currentVersion: app.getVersion(),
      latestVersion: version,
      available,
      downloadPercent: 0,
      message: available
        ? `Version ${version} ist verfügbar.`
        : `Du nutzt bereits die neueste Version (${app.getVersion()}).`,
      error: null,
      assetName: asset?.name ?? null,
      assetUrl: asset?.browser_download_url ?? null,
    }
    if (available && !asset) {
      state.phase = 'error'
      state.error = 'Release gefunden, aber kein passendes Installationspaket.'
      state.available = false
    }
  } catch (e) {
    state = {
      ...idleStatus(),
      phase: 'error',
      error: e instanceof Error ? e.message : String(e),
      message: 'Update-Prüfung fehlgeschlagen.',
    }
  }
  return getUpdateStatus()
}

export async function downloadUpdate(): Promise<UpdateStatus> {
  if (!state.assetUrl || !state.assetName) {
    state.phase = 'error'
    state.error = 'Kein Download-Asset vorhanden. Bitte zuerst prüfen.'
    return getUpdateStatus()
  }
  state.phase = 'downloading'
  state.downloadPercent = 0
  state.message = 'Update wird heruntergeladen…'
  state.error = null
  const dir = path.join(app.getPath('temp'), 'acroform-pdf-updates')
  fs.mkdirSync(dir, { recursive: true })
  const dest = path.join(dir, state.assetName)
  try {
    await downloadFile(state.assetUrl, dest, (pct) => {
      state.downloadPercent = pct
      state.message = `Download: ${pct}%`
    })
    downloadedPath = dest
    state.phase = 'ready'
    state.downloadPercent = 100
    state.message = 'Download fertig. Installation kann starten.'
  } catch (e) {
    state.phase = 'error'
    state.error = e instanceof Error ? e.message : String(e)
    state.message = 'Download fehlgeschlagen.'
  }
  return getUpdateStatus()
}

export async function installUpdate(): Promise<UpdateStatus> {
  if (!downloadedPath || !fs.existsSync(downloadedPath)) {
    state.phase = 'error'
    state.error = 'Keine heruntergeladene Datei. Bitte erneut laden.'
    return getUpdateStatus()
  }
  try {
    if (process.platform === 'win32') {
      spawn(downloadedPath, [], { detached: true, stdio: 'ignore' }).unref()
      state.message = 'Installer gestartet. Die App wird beendet.'
      setTimeout(() => app.quit(), 1200)
    } else {
      const deb = downloadedPath
      const script = `#!/bin/bash
set -e
pkexec apt-get install -y "${deb}" || pkexec dpkg -i "${deb}"
nohup acroform-pdf --no-sandbox >/dev/null 2>&1 &
`
      const helper = path.join(app.getPath('temp'), 'acroform-pdf-apply-update.sh')
      fs.writeFileSync(helper, script, { mode: 0o755 })
      spawn('bash', [helper], { detached: true, stdio: 'ignore' }).unref()
      state.message =
        'Installation startet. Bitte Systemdialog bestätigen – die App startet danach neu.'
      setTimeout(() => app.quit(), 1800)
    }
    state.phase = 'ready'
  } catch (e) {
    state.phase = 'error'
    state.error = e instanceof Error ? e.message : String(e)
    // Fallback: open folder
    if (downloadedPath) void shell.showItemInFolder(downloadedPath)
  }
  return getUpdateStatus()
}
