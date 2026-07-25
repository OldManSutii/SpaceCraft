import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Duplicated from src/main/ocr.ts rather than imported from it: this file's
// own .d.ts is included in the renderer's tsconfig (so window.ocr is typed
// there), but src/main isn't part of that project's file set — importing
// the type across that boundary fails tsc's project-reference check even
// though it's erased at compile time. Keep this shape in sync with
// OcrResult/OcrWord in src/main/ocr.ts by hand.
interface OcrWord {
  text: string
  confidence: number
}
interface OcrResult {
  text: string
  confidence: number
  words: OcrWord[]
}
interface OcrError {
  error: string
}
type OcrBatchEntry = OcrResult | OcrError

const storeApi = {
  read: (name: string) => ipcRenderer.invoke('store:read', name),
  write: (name: string, data: unknown) => ipcRenderer.invoke('store:write', name, data)
}

const ocrApi = {
  recognize: (imageBytes: Uint8Array): Promise<OcrResult> => ipcRenderer.invoke('ocr:recognize', imageBytes),
  /** Recognizes several images concurrently across a small worker pool — see recognizeBatch() in src/main/ocr.ts. Results are returned in the same order as the input; a per-image failure is an { error } entry rather than rejecting the whole call. */
  recognizeBatch: (imagesBytes: Uint8Array[]): Promise<OcrBatchEntry[]> => ipcRenderer.invoke('ocr:recognizeBatch', imagesBytes)
}

contextBridge.exposeInMainWorld('electron', electronAPI)
contextBridge.exposeInMainWorld('store', storeApi)
contextBridge.exposeInMainWorld('ocr', ocrApi)

export type StoreApi = typeof storeApi
export type OcrApi = typeof ocrApi
