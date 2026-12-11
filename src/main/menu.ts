import { Menu, type BrowserWindow, app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { MenuAction } from '../shared/types'
import { loadSettings } from './store'

function buildRecentMenuItems(win: BrowserWindow | null): Electron.MenuItemConstructorOptions[] {
  const recents = loadSettings().recentPdfPaths.filter((p) => {
    try {
      return fs.existsSync(p)
    } catch {
      return false
    }
  })
  if (!recents.length) {
    return [{ label: 'Keine Einträge', enabled: false }]
  }
  return recents.map((filePath) => ({
    label: path.basename(filePath),
    toolTip: filePath,
    click: () => {
      if (!win || win.isDestroyed()) return
      win.webContents.send('open-paths', [filePath])
    },
  }))
}

export function rebuildAppMenu(win: BrowserWindow | null): void {
  buildAppMenu(win)
}

export function buildAppMenu(win: BrowserWindow | null): void {
  const send = (action: MenuAction) => {
    if (!win || win.isDestroyed()) return
    win.webContents.send('menu-action', action)
  }
  const isMac = process.platform === 'darwin'

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              {
                label: 'Einstellungen…',
                accelerator: 'CmdOrCtrl+,',
                click: () => send('settings'),
              },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    {
      label: 'Datei',
      submenu: [
        { label: 'Öffnen…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { label: 'Zuletzt geöffnet', submenu: buildRecentMenuItems(win) },
        { label: 'Speichern', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        {
          label: 'Speichern unter…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send('save-as'),
        },
        { label: 'Tab schließen', accelerator: 'CmdOrCtrl+W', click: () => send('close-tab') },
        { type: 'separator' },
        { label: 'Drucken…', accelerator: 'CmdOrCtrl+P', click: () => send('print') },
        { label: 'Per E-Mail senden…', click: () => send('email') },
        { type: 'separator' },
        { label: 'PDFs zusammenführen…', click: () => send('merge') },
        { label: 'Seiten extrahieren…', click: () => send('extract-pages') },
        { label: 'Formular flatten…', click: () => send('flatten') },
        { type: 'separator' },
        { label: 'T2med-Zuordnung speichern…', click: () => send('export-t2-meta') },
        { label: 'Felder → JSON…', click: () => send('export-fields-json') },
        { label: 'Felder → CSV…', click: () => send('export-fields-csv') },
        { label: 'Felder → FDF…', click: () => send('export-fdf') },
        { label: 'Felder → XFDF…', click: () => send('export-xfdf') },
        { label: 'FDF importieren…', click: () => send('import-fdf') },
        { label: 'XFDF importieren…', click: () => send('import-xfdf') },
        { type: 'separator' },
        { label: 'Seite als PNG…', click: () => send('export-png') },
        { label: 'Seite als JPEG…', click: () => send('export-jpeg') },
        { label: 'PDF/A-light exportieren…', click: () => send('export-pdfa') },
        { type: 'separator' },
        { label: 'Favoriten exportieren…', click: () => send('export-favorites') },
        { label: 'Favoriten importieren…', click: () => send('import-favorites') },
        { type: 'separator' },
        { label: 'Im Ordner zeigen', click: () => send('reveal') },
        ...(isMac
          ? []
          : [
              { type: 'separator' as const },
              {
                label: 'Einstellungen…',
                accelerator: 'CmdOrCtrl+,',
                click: () => send('settings'),
              },
              { type: 'separator' as const },
              { role: 'quit' as const, label: 'Beenden' },
            ]),
      ],
    },
    {
      label: 'Bearbeiten',
      submenu: [
        { label: 'Rückgängig', accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
        {
          label: 'Wiederholen',
          accelerator: 'CmdOrCtrl+Shift+Z',
          click: () => send('redo'),
        },
        { type: 'separator' },
        // Accelerators for C/V/D are handled in renderer + before-input-event
        // so Chromium does not swallow them on Linux.
        { label: 'Kopieren', accelerator: 'CmdOrCtrl+C', click: () => send('copy') },
        { label: 'Einfügen', accelerator: 'CmdOrCtrl+V', click: () => send('paste') },
        { label: 'Duplizieren', accelerator: 'CmdOrCtrl+D', click: () => send('duplicate') },
        { label: 'Alles auswählen', accelerator: 'CmdOrCtrl+A', click: () => send('select-all') },
        {
          label: 'Auswahl löschen',
          accelerator: 'Delete',
          click: () => send('delete-selected'),
        },
        { type: 'separator' },
        {
          label: 'Formular analysieren…',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => send('analyze-form'),
        },
        { label: 'Suchen…', accelerator: 'CmdOrCtrl+F', click: () => send('find') },
      ],
    },
    {
      label: 'Seite',
      submenu: [
        { label: 'Leere Seite einfügen', click: () => send('insert-blank-page') },
        { label: 'Seite löschen', click: () => send('delete-page') },
        { label: 'Seite drehen (90°)', click: () => send('rotate-page-cw') },
      ],
    },
    {
      label: 'Ansicht',
      submenu: [
        { label: 'Vergrößern', accelerator: 'CmdOrCtrl+=', click: () => send('zoom-in') },
        { label: 'Verkleinern', accelerator: 'CmdOrCtrl+-', click: () => send('zoom-out') },
        { label: 'Zoom zurücksetzen', accelerator: 'CmdOrCtrl+0', click: () => send('zoom-reset') },
        { label: 'Seitenbreite', click: () => send('fit-width') },
        { label: 'Ganze Seite', click: () => send('fit-page') },
        { type: 'separator' },
        { label: 'Ansicht drehen CW', click: () => send('rotate-view-cw') },
        { label: 'Ansicht drehen CCW', click: () => send('rotate-view-ccw') },
        { type: 'separator' },
        { label: 'Navigation ein/aus', accelerator: 'CmdOrCtrl+B', click: () => send('toggle-nav') },
        { label: 'Raster-Snap', click: () => send('toggle-snap') },
        { label: 'Dunkelmodus', click: () => send('toggle-dark') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Vollbild' },
      ],
    },
    {
      label: 'Hilfe',
      submenu: [
        { label: 'Hilfe…', click: () => send('shortcuts') },
        {
          label: 'Befüllen-Demo öffnen',
          click: () => send('open-fill-demo'),
        },
        { label: 'Auf Updates prüfen…', click: () => send('check-updates') },
        {
          label: 'GitHub-Repository',
          click: () => {
            void shell.openExternal('https://github.com/AniGerm/AcroFormPDF')
          },
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
