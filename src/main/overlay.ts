import { BrowserWindow, desktopCapturer, ipcMain } from 'electron'
import { join } from 'node:path'
import { is } from '@electron-toolkit/utils'
import { readStore, writeStore } from './store'

export interface CaptureSource {
  id: string
  name: string
  thumbnailDataUrl: string
}

interface OverlayWindowState {
  enabled?: boolean
}

// A second BrowserWindow (Electron only creates the main one by default), not a second
// entry point — it loads the same renderer bundle with ?overlay=1 appended, and
// main.tsx branches on that to render the overlay UI instead of the normal 4-tab app.
let overlayWindow: BrowserWindow | null = null

function createOverlayWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 380,
    height: 320,
    minWidth: 260,
    minHeight: 160,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false
    }
  })
  // 'screen-saver' level keeps the overlay above fullscreen/exclusive-fullscreen games on
  // platforms that support it (macOS in particular) — the default alwaysOnTop level doesn't.
  win.setAlwaysOnTop(true, 'screen-saver')
  // Click-through by default, per the roadmap's design — an explicit toggle in the overlay's
  // own UI (see OverlayWindow.tsx) flips this off when the user needs to interact with it.
  win.setIgnoreMouseEvents(true, { forward: true })

  win.on('ready-to-show', () => win.show())
  win.on('closed', () => {
    overlayWindow = null
    persistEnabled(false)
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?overlay=1`)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), { search: 'overlay=1' })
  }
  return win
}

async function persistEnabled(enabled: boolean): Promise<void> {
  await writeStore('overlayWindow', { enabled })
}

export function isOverlayVisible(): boolean {
  return overlayWindow !== null
}

export function setOverlayVisible(visible: boolean): void {
  if (visible) {
    if (!overlayWindow) overlayWindow = createOverlayWindow()
    else overlayWindow.show()
    persistEnabled(true)
  } else {
    overlayWindow?.close()
  }
}

export function setOverlayClickThrough(clickThrough: boolean): void {
  overlayWindow?.setIgnoreMouseEvents(clickThrough, { forward: true })
}

/** Reopens the overlay on launch if it was left open at last quit — read-only, main is the sole writer of overlay-window.json so this never races the renderer's own overlay.json (pollIntervalMs/captureSource/lastSnapshot), which is a separate file. */
export async function restoreOverlayIfEnabled(): Promise<void> {
  const state = (await readStore('overlayWindow')) as OverlayWindowState | null
  if (state?.enabled) setOverlayVisible(true)
}

export function registerOverlayIpc(): void {
  ipcMain.handle('overlay:getSources', async (): Promise<CaptureSource[]> => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 150, height: 150 }
    })
    return sources.map((s) => ({ id: s.id, name: s.name, thumbnailDataUrl: s.thumbnail.toDataURL() }))
  })
  ipcMain.handle('overlay:isVisible', () => isOverlayVisible())
  ipcMain.handle('overlay:setVisible', (_event, visible: boolean) => setOverlayVisible(visible))
  ipcMain.handle('overlay:setClickThrough', (_event, clickThrough: boolean) =>
    setOverlayClickThrough(clickThrough)
  )
}
