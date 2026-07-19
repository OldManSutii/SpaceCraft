import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

const storeApi = {
  read: (name: string) => ipcRenderer.invoke('store:read', name),
  write: (name: string, data: unknown) => ipcRenderer.invoke('store:write', name, data)
}

const ocrApi = {
  recognize: (imageBytes: Uint8Array): Promise<string> => ipcRenderer.invoke('ocr:recognize', imageBytes)
}

contextBridge.exposeInMainWorld('electron', electronAPI)
contextBridge.exposeInMainWorld('store', storeApi)
contextBridge.exposeInMainWorld('ocr', ocrApi)

export type StoreApi = typeof storeApi
export type OcrApi = typeof ocrApi
