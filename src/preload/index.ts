import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppSettings,
  FavoriteField,
  MenuAction,
  UnsavedDialogChoice,
  UpdateStatus,
} from '../shared/types'
import type { IcdCatalogEntry } from '../shared/icd'

export interface OpenedPdf {
  path: string
  data: ArrayBuffer
}

const api = {
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('get-settings'),
  saveSettings: (partial: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke('save-settings', partial),
  getFavorites: (): Promise<FavoriteField[]> => ipcRenderer.invoke('get-favorites'),
  saveFavorites: (favorites: FavoriteField[]): Promise<FavoriteField[]> =>
    ipcRenderer.invoke('save-favorites', favorites),
  getIcdCatalog: (): Promise<IcdCatalogEntry[]> => ipcRenderer.invoke('get-icd-catalog'),
  saveIcdOverride: (code: string, label: string): Promise<IcdCatalogEntry[]> =>
    ipcRenderer.invoke('save-icd-override', code, label),
  deleteIcdOverride: (code: string): Promise<IcdCatalogEntry[]> =>
    ipcRenderer.invoke('delete-icd-override', code),
  addIcdEntry: (code: string, label: string): Promise<IcdCatalogEntry[]> =>
    ipcRenderer.invoke('add-icd-entry', code, label),
  openPdfDialog: (): Promise<OpenedPdf[] | null> => ipcRenderer.invoke('open-pdf-dialog'),
  readPdf: (filePath: string): Promise<ArrayBuffer> =>
    ipcRenderer.invoke('read-pdf', filePath),
  savePdfDialog: (
    suggestedName: string,
    data: ArrayBuffer,
  ): Promise<string | null> => ipcRenderer.invoke('save-pdf-dialog', suggestedName, data),
  savePdf: (filePath: string, data: ArrayBuffer): Promise<string> =>
    ipcRenderer.invoke('save-pdf', filePath, data),
  writeBesidePdf: (
    pdfPath: string,
    content: string,
    suffix?: string,
  ): Promise<string> => ipcRenderer.invoke('write-beside-pdf', pdfPath, content, suffix),
  readBesidePdf: (pdfPath: string, suffix?: string): Promise<string | null> =>
    ipcRenderer.invoke('read-beside-pdf', pdfPath, suffix),
  writeMetaSubdir: (
    pdfPath: string,
    pdfData: ArrayBuffer,
    content: string,
    suffix?: string,
  ): Promise<{ pdfPath: string; metaPath: string }> =>
    ipcRenderer.invoke('write-meta-subdir', pdfPath, pdfData, content, suffix),
  writeT2Zip: (
    pdfPath: string,
    pdfData: ArrayBuffer,
    metaContent: string,
    suffix?: string,
  ): Promise<string> =>
    ipcRenderer.invoke('write-t2-zip', pdfPath, pdfData, metaContent, suffix),
  exportT2MetaDialog: (
    suggestedName: string,
    content: string,
    suffix?: string,
  ): Promise<string | null> =>
    ipcRenderer.invoke('export-t2-meta-dialog', suggestedName, content, suffix),
  exportFavoritesDialog: (favorites: FavoriteField[]): Promise<string | null> =>
    ipcRenderer.invoke('export-favorites-dialog', favorites),
  importFavoritesDialog: (): Promise<FavoriteField[] | null> =>
    ipcRenderer.invoke('import-favorites-dialog'),
  exportTextDialog: (
    suggestedName: string,
    content: string,
    kind: string,
  ): Promise<string | null> =>
    ipcRenderer.invoke('export-text-dialog', suggestedName, content, kind),
  importTextDialog: (kind: 'fdf' | 'xfdf'): Promise<string | null> =>
    ipcRenderer.invoke('import-text-dialog', kind),
  exportImageDialog: (suggestedName: string, dataUrl: string): Promise<string | null> =>
    ipcRenderer.invoke('export-image-dialog', suggestedName, dataUrl),
  printPdf: (data: ArrayBuffer): Promise<boolean> => ipcRenderer.invoke('print-pdf', data),
  emailPdf: (filePath: string | null, data: ArrayBuffer): Promise<boolean> =>
    ipcRenderer.invoke('email-pdf', filePath, data),
  getPlatform: (): Promise<string> => ipcRenderer.invoke('get-platform'),
  getVersion: (): Promise<string> => ipcRenderer.invoke('get-version'),
  revealInFolder: (filePath: string): Promise<void> =>
    ipcRenderer.invoke('reveal-in-folder', filePath),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('open-external', url),
  updateStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke('update-status'),
  checkUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke('check-update'),
  downloadUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke('download-update'),
  installUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke('install-update'),
  onMenuAction: (cb: (action: MenuAction) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, action: MenuAction) => cb(action)
    ipcRenderer.on('menu-action', handler)
    return () => ipcRenderer.removeListener('menu-action', handler)
  },
  /** PDFs passed on the command line / from the file manager (Nautilus %U). */
  getStartupFiles: (): Promise<string[]> => ipcRenderer.invoke('get-startup-files'),
  rendererReady: (): Promise<boolean> => ipcRenderer.invoke('renderer-ready'),
  onOpenPaths: (cb: (paths: string[]) => void): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, paths: string[]) => cb(paths)
    ipcRenderer.on('open-paths', handler)
    return () => ipcRenderer.removeListener('open-paths', handler)
  },
  showUnsavedDialog: (): Promise<UnsavedDialogChoice> =>
    ipcRenderer.invoke('show-unsaved-dialog'),
  finishClose: (options?: { quit?: boolean }): Promise<boolean> =>
    ipcRenderer.invoke('finish-close', options),
  closePromptFinished: (): Promise<boolean> =>
    ipcRenderer.invoke('close-prompt-finished'),
  recordRecentPdfs: (paths: string[]): Promise<AppSettings> =>
    ipcRenderer.invoke('record-recent-pdfs', paths),
  onBeforeClose: (
    cb: (payload: { quit: boolean }) => void,
  ): (() => void) => {
    const handler = (_: Electron.IpcRendererEvent, payload: { quit: boolean }) =>
      cb(payload)
    ipcRenderer.on('app-before-close', handler)
    return () => ipcRenderer.removeListener('app-before-close', handler)
  },
}

contextBridge.exposeInMainWorld('acroform', api)
export type AcroFormApi = typeof api
