import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

const storeApi = {
  read: (name: string) => ipcRenderer.invoke('store:read', name),
  write: (name: string, data: unknown) => ipcRenderer.invoke('store:write', name, data)
}

contextBridge.exposeInMainWorld('electron', electronAPI)
contextBridge.exposeInMainWorld('store', storeApi)

export type StoreApi = typeof storeApi
