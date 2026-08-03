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
  /** Data-URL PNG of what OCR actually read (the region crop, when a region was given) — see OcrResult in src/main/ocr.ts. */
  croppedImage?: string
}
interface OcrError {
  error: string
}
type OcrBatchEntry = OcrResult | OcrError
// Duplicated from src/main/ocrRegions.ts, same cross-tsconfig-project reason as above.
type OcrRegion = 'corpRequestsPanel' | 'overlayInventoryPanel'

// Duplicated from src/main/overlay.ts for the same cross-tsconfig-project reason as the OCR
// types above.
interface CaptureSource {
  id: string
  name: string
  thumbnailDataUrl: string
}

const storeApi = {
  read: (name: string) => ipcRenderer.invoke('store:read', name),
  write: (name: string, data: unknown) => ipcRenderer.invoke('store:write', name, data)
}

const ocrApi = {
  /** `region`, when given, crops to a known UI element's calibrated screen position before OCR (src/main/ocrRegions.ts) — omit it for a plain whole-image recognize (e.g. the overlay tool, which has no fixed target region). */
  recognize: (imageBytes: Uint8Array, region?: OcrRegion): Promise<OcrResult> =>
    ipcRenderer.invoke('ocr:recognize', imageBytes, region),
  /** Recognizes several images concurrently across a small worker pool — see recognizeBatch() in src/main/ocr.ts. Results are returned in the same order as the input; a per-image failure is an { error } entry rather than rejecting the whole call. */
  recognizeBatch: (imagesBytes: Uint8Array[], region?: OcrRegion): Promise<OcrBatchEntry[]> =>
    ipcRenderer.invoke('ocr:recognizeBatch', imagesBytes, region)
}

const overlayApi = {
  getSources: (): Promise<CaptureSource[]> => ipcRenderer.invoke('overlay:getSources'),
  isVisible: (): Promise<boolean> => ipcRenderer.invoke('overlay:isVisible'),
  setVisible: (visible: boolean): Promise<void> => ipcRenderer.invoke('overlay:setVisible', visible),
  isClickThrough: (): Promise<boolean> => ipcRenderer.invoke('overlay:isClickThrough'),
  setClickThrough: (clickThrough: boolean): Promise<void> =>
    ipcRenderer.invoke('overlay:setClickThrough', clickThrough),
  /** Fires whenever click-through changes for any reason — the checkbox, or the global
   *  Ctrl+Shift+O shortcut (which can fire while this window isn't focused, so the renderer
   *  can't assume it's the only source of truth). Returns an unsubscribe function. */
  onClickThroughChanged: (callback: (clickThrough: boolean) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, clickThrough: boolean): void => callback(clickThrough)
    ipcRenderer.on('overlay:clickThroughChanged', listener)
    return () => ipcRenderer.removeListener('overlay:clickThroughChanged', listener)
  }
}

contextBridge.exposeInMainWorld('electron', electronAPI)
contextBridge.exposeInMainWorld('store', storeApi)
contextBridge.exposeInMainWorld('ocr', ocrApi)
contextBridge.exposeInMainWorld('overlay', overlayApi)

export type StoreApi = typeof storeApi
export type OcrApi = typeof ocrApi
export type OverlayApi = typeof overlayApi
