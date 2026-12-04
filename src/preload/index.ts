import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppSettings,
  FavoriteField,
  UpdateStatus,
} from '../shared/types'

const api = {
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('get-settings'),
  saveSettings: (partial: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke('save-settings', partial),
  getFavorites: (): Promise<FavoriteField[]> => ipcRenderer.invoke('get-favorites'),
  saveFavorites: (favorites: FavoriteField[]): Promise<FavoriteField[]> =>
    ipcRenderer.invoke('save-favorites', favorites),
  openPdfDialog: (): Promise<{ path: string; data: ArrayBuffer } | null> =>
    ipcRenderer.invoke('open-pdf-dialog'),
  readPdf: (filePath: string): Promise<ArrayBuffer> =>
    ipcRenderer.invoke('read-pdf', filePath),
  savePdfDialog: (
    suggestedName: string,
    data: ArrayBuffer,
  ): Promise<string | null> => ipcRenderer.invoke('save-pdf-dialog', suggestedName, data),
  savePdf: (filePath: string, data: ArrayBuffer): Promise<string> =>
    ipcRenderer.invoke('save-pdf', filePath, data),
  exportFavoritesDialog: (favorites: FavoriteField[]): Promise<string | null> =>
    ipcRenderer.invoke('export-favorites-dialog', favorites),
  importFavoritesDialog: (): Promise<FavoriteField[] | null> =>
    ipcRenderer.invoke('import-favorites-dialog'),
  getPlatform: (): Promise<string> => ipcRenderer.invoke('get-platform'),
  getVersion: (): Promise<string> => ipcRenderer.invoke('get-version'),
  revealInFolder: (filePath: string): Promise<void> =>
    ipcRenderer.invoke('reveal-in-folder', filePath),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('open-external', url),
  updateStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke('update-status'),
  checkUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke('check-update'),
  downloadUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke('download-update'),
  installUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke('install-update'),
}

contextBridge.exposeInMainWorld('acroform', api)

export type AcroFormApi = typeof api
