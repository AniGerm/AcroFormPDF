import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import {
  loadSettings,
  saveSettings,
  loadFavorites,
  saveFavorites,
  recordRecentPdfPaths,
  getIcdCatalog,
  saveIcdOverride,
  deleteIcdOverride,
  addIcdEntry,
} from './store'
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  installUpdate,
  setGithubRepo,
} from './updates'
import { buildAppMenu, rebuildAppMenu } from './menu'
import type { AppSettings, FavoriteField, UnsavedDialogChoice } from '../shared/types'
import { dataUrlToBytes, isJpegDataUrl } from '../shared/dataUrl'
import { buildZip } from './zipStore'
import { collectPdfPathsFromArgv } from './cliArgs'

app.setName('AcroForm PDF')

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox')
  app.commandLine.appendSwitch('disable-gpu-sandbox')
}
if (process.platform === 'win32') {
  app.setAppUserModelId('com.acroformpdf.app')
}

let mainWindow: BrowserWindow | null = null
let skipUnsavedCloseCheck = false
/** Blocks duplicate close→prompt IPC (GNOME can emit window `close` twice). */
let unsavedPromptActive = false
/** Coalesce concurrent show-unsaved-dialog invokes into one message box. */
let unsavedDialogInFlight: Promise<UnsavedDialogChoice> | null = null
const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL
/** PDFs waiting until the renderer subscribed / finished loading. */
const pendingOpenPaths: string[] = []
let rendererReady = false

function queueOpenPaths(paths: string[]): void {
  const unique = [...new Set(paths.filter(Boolean))]
  if (!unique.length) return
  if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) {
    for (const p of unique) {
      if (!pendingOpenPaths.includes(p)) pendingOpenPaths.push(p)
    }
    return
  }
  mainWindow.webContents.send('open-paths', unique)
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function flushPendingOpenPaths(): void {
  if (!pendingOpenPaths.length) return
  const paths = pendingOpenPaths.splice(0, pendingOpenPaths.length)
  queueOpenPaths(paths)
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    queueOpenPaths(collectPdfPathsFromArgv(argv))
  })
}

// macOS / some Linux portals deliver files via open-file before ready.
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  queueOpenPaths([filePath])
})

function preloadPath(): string {
  const candidates = [
    path.join(__dirname, 'preload.js'),
    path.join(__dirname, 'preload.mjs'),
  ]
  for (const c of candidates) {
    if (fs.existsSync(c)) return c
  }
  return candidates[0]
}

function appIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath, 'resources', 'icon.png'),
    path.join(process.resourcesPath, 'icon.png'),
    path.join(__dirname, '../../resources/icon.png'),
    path.join(app.getAppPath(), 'resources/icon.png'),
  ]
  return candidates.find((p) => fs.existsSync(p))
}

function createWindow(): BrowserWindow {
  const icon = appIconPath()
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'AcroForm PDF',
    backgroundColor: '#f5f5f7',
    show: false,
    autoHideMenuBar: false,
    ...(icon ? { icon } : {}),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  })

  let revealed = false
  // GNOME often maps the window, applies a saved size, and fires one unmaximize after maximize.
  let resistStartupUnmaximize = 1
  const reveal = () => {
    if (win.isDestroyed() || revealed) return
    revealed = true
    // Maximized (not exclusive fullscreen): keeps the app menu bar visible on GNOME.
    // show() first — maximize-before-show is often deferred/ignored until mapped.
    win.setMenuBarVisibility(true)
    win.show()
    try {
      win.maximize()
    } catch {
      /* ignore */
    }
  }
  win.on('unmaximize', () => {
    if (resistStartupUnmaximize <= 0 || win.isDestroyed()) return
    resistStartupUnmaximize -= 1
    try {
      win.maximize()
    } catch {
      /* ignore */
    }
  })
  win.once('ready-to-show', reveal)
  const showFallback = setTimeout(reveal, 2500)
  win.webContents.on('did-finish-load', () => {
    clearTimeout(showFallback)
    reveal()
    // Renderer may still be mounting; startup files also go via get-startup-files.
  })
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    clearTimeout(showFallback)
    console.error('Window load failed:', code, desc, url)
    reveal()
  })

  if (VITE_DEV_SERVER_URL) void win.loadURL(VITE_DEV_SERVER_URL)
  else void win.loadFile(path.join(__dirname, '../dist/index.html'))

  buildAppMenu(win)

  win.on('close', (e) => {
    if (skipUnsavedCloseCheck) {
      skipUnsavedCloseCheck = false
      unsavedPromptActive = false
      return
    }
    e.preventDefault()
    if (unsavedPromptActive) return
    unsavedPromptActive = true
    win.webContents.send('app-before-close', { quit: true })
  })

  return win
}

function registerIpc(): void {
  ipcMain.handle('get-settings', () => loadSettings())
  ipcMain.handle('save-settings', (_e, partial: Partial<AppSettings>) => {
    const next = { ...loadSettings(), ...partial }
    if (partial.githubRepo) {
      try {
        setGithubRepo(partial.githubRepo)
      } catch {
        /* keep */
      }
    }
    return saveSettings(next)
  })
  ipcMain.handle('get-favorites', () => loadFavorites())
  ipcMain.handle('save-favorites', (_e, favorites: FavoriteField[]) =>
    saveFavorites(favorites),
  )

  ipcMain.handle('get-icd-catalog', () => getIcdCatalog())
  ipcMain.handle('save-icd-override', (_e, code: string, label: string) =>
    saveIcdOverride(String(code ?? ''), String(label ?? '')),
  )
  ipcMain.handle('delete-icd-override', (_e, code: string) =>
    deleteIcdOverride(String(code ?? '')),
  )
  ipcMain.handle('add-icd-entry', (_e, code: string, label: string) =>
    addIcdEntry(String(code ?? ''), String(label ?? '')),
  )

  ipcMain.handle('open-pdf-dialog', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'PDF öffnen',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['openFile', 'multiSelections'],
    })
    if (result.canceled || !result.filePaths.length) return null
    return result.filePaths.map((filePath) => {
      const data = fs.readFileSync(filePath)
      return {
        path: filePath,
        data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      }
    })
  })

  ipcMain.handle('read-pdf', async (_e, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath.toLowerCase().endsWith('.pdf')) {
      throw new Error('Ungültiger PDF-Pfad')
    }
    const data = fs.readFileSync(path.resolve(filePath))
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  })

  ipcMain.handle(
    'save-pdf-dialog',
    async (_e, suggestedName: string, data: ArrayBuffer) => {
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: 'PDF speichern',
        defaultPath: suggestedName || 'formular.pdf',
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      })
      if (result.canceled || !result.filePath) return null
      fs.writeFileSync(result.filePath, Buffer.from(data))
      return result.filePath
    },
  )

  ipcMain.handle(
    'write-beside-pdf',
    async (_e, pdfPath: string, content: string, suffix?: string) => {
      if (typeof pdfPath !== 'string' || !pdfPath.toLowerCase().endsWith('.pdf')) {
        throw new Error('Ungültiger PDF-Pfad')
      }
      if (typeof content !== 'string') throw new Error('Ungültige Zuordnung')
      const raw = typeof suffix === 'string' && suffix.trim() ? suffix.trim() : '_meta.json'
      const s = raw.startsWith('.') || raw.startsWith('_') ? raw : `.${raw}`
      const resolved = path.resolve(pdfPath)
      const metaPath = resolved.replace(/\.pdf$/i, s)
      fs.writeFileSync(metaPath, content, 'utf8')
      return metaPath
    },
  )

  ipcMain.handle(
    'read-beside-pdf',
    async (_e, pdfPath: string, suffix?: string) => {
      if (typeof pdfPath !== 'string' || !pdfPath.toLowerCase().endsWith('.pdf')) {
        return null
      }
      const raw = typeof suffix === 'string' && suffix.trim() ? suffix.trim() : '_meta.json'
      const s = raw.startsWith('.') || raw.startsWith('_') ? raw : `.${raw}`
      const metaPath = path.resolve(pdfPath).replace(/\.pdf$/i, s)
      try {
        if (!fs.existsSync(metaPath)) return null
        return fs.readFileSync(metaPath, 'utf8')
      } catch {
        return null
      }
    },
  )

  ipcMain.handle(
    'write-meta-subdir',
    async (_e, pdfPath: string, pdfData: ArrayBuffer, content: string, suffix?: string) => {
      if (typeof pdfPath !== 'string' || !pdfPath.toLowerCase().endsWith('.pdf')) {
        throw new Error('Ungültiger PDF-Pfad')
      }
      if (typeof content !== 'string') throw new Error('Ungültige Zuordnung')
      const raw = typeof suffix === 'string' && suffix.trim() ? suffix.trim() : '_meta.json'
      const s = raw.startsWith('.') || raw.startsWith('_') ? raw : `.${raw}`
      const resolved = path.resolve(pdfPath)
      const base = path.basename(resolved, path.extname(resolved))
      const parent = path.dirname(resolved)
      // Already inside Formular/Formular.pdf → keep that folder; else create it.
      const dir = path.basename(parent) === base ? parent : path.join(parent, base)
      fs.mkdirSync(dir, { recursive: true })
      const packagedPdf = path.join(dir, `${base}.pdf`)
      const metaPath = path.join(dir, `${base}${s}`)
      fs.writeFileSync(packagedPdf, Buffer.from(pdfData))
      fs.writeFileSync(metaPath, content, 'utf8')
      // Remove a leftover PDF outside the package folder (same basename).
      if (path.resolve(resolved) !== path.resolve(packagedPdf) && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved)
        } catch {
          /* ignore */
        }
      }
      return { pdfPath: packagedPdf, metaPath }
    },
  )

  ipcMain.handle(
    'write-t2-zip',
    async (_e, pdfPath: string, pdfData: ArrayBuffer, metaContent: string, suffix?: string) => {
      if (typeof pdfPath !== 'string' || !pdfPath.toLowerCase().endsWith('.pdf')) {
        throw new Error('Ungültiger PDF-Pfad')
      }
      if (typeof metaContent !== 'string') throw new Error('Ungültige Zuordnung')
      const raw = typeof suffix === 'string' && suffix.trim() ? suffix.trim() : '_meta.json'
      const s = raw.startsWith('.') || raw.startsWith('_') ? raw : `.${raw}`
      const resolved = path.resolve(pdfPath)
      const base = path.basename(resolved, path.extname(resolved))
      const zipPath = resolved.replace(/\.pdf$/i, '.zip')
      const zip = buildZip([
        { name: `${base}.pdf`, data: Buffer.from(pdfData) },
        { name: `${base}${s}`, data: Buffer.from(metaContent, 'utf8') },
      ])
      fs.writeFileSync(zipPath, zip)
      return zipPath
    },
  )

  ipcMain.handle(
    'export-t2-meta-dialog',
    async (_e, suggestedName: string, content: string, suffix?: string) => {
      const raw = typeof suffix === 'string' && suffix.trim() ? suffix.trim() : '_meta.json'
      const s = raw.startsWith('.') || raw.startsWith('_') ? raw : `.${raw}`
      const ext = s.replace(/^[._]/, '') || 'meta.json'
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: 'T2med-Zuordnung speichern',
        defaultPath: suggestedName || `Formular${s}`,
        filters: [
          { name: `T2med Zuordnung (*${s})`, extensions: [ext] },
          { name: 'JSON', extensions: ['json'] },
        ],
      })
      if (result.canceled || !result.filePath) return null
      let out = result.filePath
      const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (!new RegExp(`${esc}$`, 'i').test(out)) {
        if (/\.json$/i.test(out)) out = out.replace(/\.json$/i, s)
        else out = `${out}${s}`
      }
      fs.writeFileSync(out, content, 'utf8')
      return out
    },
  )

  ipcMain.handle('save-pdf', async (_e, filePath: string, data: ArrayBuffer) => {
    if (typeof filePath !== 'string' || !filePath.toLowerCase().endsWith('.pdf')) {
      throw new Error('Ungültiger PDF-Pfad')
    }
    const resolved = path.resolve(filePath)
    fs.writeFileSync(resolved, Buffer.from(data))
    return resolved
  })

  ipcMain.handle('export-favorites-dialog', async (_e, favorites: FavoriteField[]) => {
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'Favoriten exportieren',
      defaultPath: 'acroform-favoriten.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (result.canceled || !result.filePath) return null
    fs.writeFileSync(result.filePath, JSON.stringify(favorites, null, 2), 'utf8')
    return result.filePath
  })

  ipcMain.handle('import-favorites-dialog', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Favoriten importieren',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const raw = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8')) as unknown
    if (!Array.isArray(raw)) throw new Error('Ungültige Favoriten-Datei')
    return raw as FavoriteField[]
  })

  ipcMain.handle(
    'export-text-dialog',
    async (_e, suggestedName: string, content: string, kind: string) => {
      const filters =
        kind === 'csv'
          ? [{ name: 'CSV', extensions: ['csv'] }]
          : kind === 'fdf'
            ? [{ name: 'FDF', extensions: ['fdf'] }]
            : kind === 'xfdf'
              ? [{ name: 'XFDF', extensions: ['xfdf'] }]
              : [{ name: 'JSON', extensions: ['json'] }]
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: 'Exportieren',
        defaultPath: suggestedName,
        filters,
      })
      if (result.canceled || !result.filePath) return null
      fs.writeFileSync(result.filePath, content, 'utf8')
      return result.filePath
    },
  )

  ipcMain.handle('import-text-dialog', async (_e, kind: 'fdf' | 'xfdf') => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: kind === 'fdf' ? 'FDF importieren' : 'XFDF importieren',
      filters:
        kind === 'fdf'
          ? [{ name: 'FDF', extensions: ['fdf'] }]
          : [{ name: 'XFDF', extensions: ['xfdf', 'xml'] }],
      properties: ['openFile'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    return fs.readFileSync(result.filePaths[0], 'utf8')
  })

  ipcMain.handle(
    'export-image-dialog',
    async (_e, suggestedName: string, dataUrl: string) => {
      const isJpeg = isJpegDataUrl(dataUrl)
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: 'Bild exportieren',
        defaultPath: suggestedName,
        filters: [
          isJpeg
            ? { name: 'JPEG', extensions: ['jpg', 'jpeg'] }
            : { name: 'PNG', extensions: ['png'] },
        ],
      })
      if (result.canceled || !result.filePath) return null
      fs.writeFileSync(result.filePath, Buffer.from(dataUrlToBytes(dataUrl)))
      return result.filePath
    },
  )

  ipcMain.handle('print-pdf', async (_e, data: ArrayBuffer) => {
    const tmp = path.join(app.getPath('temp'), `acroform-print-${Date.now()}.pdf`)
    fs.writeFileSync(tmp, Buffer.from(data))
    const printWin = new BrowserWindow({
      show: false,
      webPreferences: { plugins: true, sandbox: false },
    })
    try {
      await printWin.loadURL(pathToFileURL(tmp).href)
      await new Promise<void>((resolve, reject) => {
        printWin.webContents.print({ silent: false, printBackground: true }, (ok, err) => {
          if (!ok && err) reject(new Error(err))
          else resolve()
        })
      })
      return true
    } finally {
      if (!printWin.isDestroyed()) printWin.close()
      try {
        fs.unlinkSync(tmp)
      } catch {
        /* ignore */
      }
    }
  })

  ipcMain.handle('email-pdf', async (_e, _filePath: string | null, data: ArrayBuffer) => {
    // Always use provided bytes so unsaved editor state is included.
    const attach = path.join(app.getPath('temp'), `acroform-mail-${Date.now()}.pdf`)
    fs.writeFileSync(attach, Buffer.from(data))
    if (process.platform === 'linux') {
      spawn('xdg-email', ['--attach', attach], { detached: true, stdio: 'ignore' }).unref()
      return true
    }
    if (process.platform === 'darwin') {
      spawn('open', ['-a', 'Mail', attach], { detached: true, stdio: 'ignore' }).unref()
      return true
    }
    // Windows: open folder so user can attach manually
    shell.showItemInFolder(attach)
    return true
  })

  ipcMain.handle('get-platform', () => process.platform)
  ipcMain.handle('get-version', () => app.getVersion())
  ipcMain.handle('reveal-in-folder', (_e, filePath: string) => {
    shell.showItemInFolder(filePath)
  })
  ipcMain.handle('open-external', (_e, url: string) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
      throw new Error('Nur http(s)-URLs erlaubt')
    }
    return shell.openExternal(url)
  })

  ipcMain.handle('update-status', () => getUpdateStatus())
  ipcMain.handle('check-update', () => checkForUpdates())
  ipcMain.handle('download-update', () => downloadUpdate())
  ipcMain.handle('install-update', () => installUpdate())

  ipcMain.handle('get-startup-files', () => {
    rendererReady = true
    const fromArgv = collectPdfPathsFromArgv(process.argv)
    const queued = pendingOpenPaths.splice(0, pendingOpenPaths.length)
    return [...new Set([...fromArgv, ...queued])]
  })

  ipcMain.handle('renderer-ready', () => {
    rendererReady = true
    flushPendingOpenPaths()
    return true
  })

  ipcMain.handle('show-unsaved-dialog', async (): Promise<UnsavedDialogChoice> => {
    if (unsavedDialogInFlight) return unsavedDialogInFlight
    unsavedDialogInFlight = (async () => {
      try {
        const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
        const opts = {
          type: 'warning' as const,
          buttons: ['Speichern', 'Verwerfen', 'Abbrechen'],
          defaultId: 0,
          cancelId: 2,
          noLink: true,
          title: 'Ungespeicherte Änderungen',
          message: 'Ungespeicherte Änderungen',
          detail: 'Möchten Sie Ihre Änderungen speichern, bevor Sie fortfahren?',
        }
        const result = parent
          ? await dialog.showMessageBox(parent, opts)
          : await dialog.showMessageBox(opts)
        if (result.response === 0) return 'save'
        if (result.response === 1) return 'discard'
        return 'cancel'
      } finally {
        unsavedDialogInFlight = null
      }
    })()
    return unsavedDialogInFlight
  })

  ipcMain.handle('finish-close', (_e, options: { quit?: boolean } | undefined) => {
    skipUnsavedCloseCheck = true
    unsavedPromptActive = false
    const quit = options?.quit !== false
    if (quit) app.quit()
    else mainWindow?.destroy()
    return true
  })

  ipcMain.handle('close-prompt-finished', () => {
    unsavedPromptActive = false
    return true
  })

  ipcMain.handle('record-recent-pdfs', (_e, paths: unknown) => {
    if (!Array.isArray(paths)) return loadSettings()
    const cleaned = paths.filter((p): p is string => typeof p === 'string')
    const settings = recordRecentPdfPaths(cleaned)
    rebuildAppMenu(mainWindow)
    return settings
  })
}

if (gotSingleInstanceLock) {
  app.whenReady().then(() => {
    const settings = loadSettings()
    try {
      setGithubRepo(settings.githubRepo)
    } catch {
      /* default */
    }
    registerIpc()
    mainWindow = createWindow()
    // Cold start from Nautilus: argv already has the PDF.
    queueOpenPaths(collectPdfPathsFromArgv(process.argv))
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow()
      else mainWindow?.show()
    })
  })
}

app.on('before-quit', (e) => {
  if (skipUnsavedCloseCheck) return
  if (!mainWindow || mainWindow.isDestroyed()) return
  e.preventDefault()
  if (unsavedPromptActive) return
  unsavedPromptActive = true
  mainWindow.webContents.send('app-before-close', { quit: true })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
