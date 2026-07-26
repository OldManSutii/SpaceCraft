import { ElectronAPI } from '@electron-toolkit/preload'
import type { StoreApi, OcrApi, OverlayApi } from './index'

declare global {
  interface Window {
    electron: ElectronAPI
    store: StoreApi
    ocr: OcrApi
    overlay: OverlayApi
  }
}
