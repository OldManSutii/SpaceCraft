import { ElectronAPI } from '@electron-toolkit/preload'
import type { StoreApi } from './index'

declare global {
  interface Window {
    electron: ElectronAPI
    store: StoreApi
  }
}
