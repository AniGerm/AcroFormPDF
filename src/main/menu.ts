import { Menu, type BrowserWindow, app, shell } from 'electron'
import type { MenuAction } from '../shared/types'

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
        {
          label: 'Öffnen…',
          accelerator: 'CmdOrCtrl+O',
          click: () => send('open'),
        },
        {
          label: 'Speichern',
          accelerator: 'CmdOrCtrl+S',
          click: () => send('save'),
        },
        {
          label: 'Speichern unter…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send('save-as'),
        },
        { type: 'separator' },
        {
          label: 'Drucken…',
          accelerator: 'CmdOrCtrl+P',
          click: () => send('print'),
        },
        { type: 'separator' },
        {
          label: 'Felder exportieren (JSON)…',
          click: () => send('export-fields-json'),
        },
        {
          label: 'Felder exportieren (CSV)…',
          click: () => send('export-fields-csv'),
        },
        {
          label: 'Favoriten exportieren…',
          click: () => send('export-favorites'),
        },
        {
          label: 'Favoriten importieren…',
          click: () => send('import-favorites'),
        },
        { type: 'separator' },
        {
          label: 'Im Ordner zeigen',
          click: () => send('reveal'),
        },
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
        { role: 'undo', label: 'Rückgängig' },
        { role: 'redo', label: 'Wiederholen' },
        { type: 'separator' },
        { role: 'cut', label: 'Ausschneiden' },
        { role: 'copy', label: 'Kopieren' },
        { role: 'paste', label: 'Einfügen' },
        { role: 'selectAll', label: 'Alles auswählen' },
        { type: 'separator' },
        {
          label: 'Auswahl löschen',
          accelerator: 'Delete',
          click: () => send('delete-selected'),
        },
      ],
    },
    {
      label: 'Ansicht',
      submenu: [
        {
          label: 'Vergrößern',
          accelerator: 'CmdOrCtrl+=',
          click: () => send('zoom-in'),
        },
        {
          label: 'Verkleinern',
          accelerator: 'CmdOrCtrl+-',
          click: () => send('zoom-out'),
        },
        {
          label: 'Zoom zurücksetzen',
          accelerator: 'CmdOrCtrl+0',
          click: () => send('zoom-reset'),
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Vollbild' },
      ],
    },
    {
      label: 'Hilfe',
      submenu: [
        {
          label: 'Auf Updates prüfen…',
          click: () => send('check-updates'),
        },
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
