import { BrowserWindow, desktopCapturer, globalShortcut, ipcMain } from 'electron'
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
let clickThroughEnabled = false

// A window created click-through-first has no way back: setIgnoreMouseEvents(true) makes
// every click (including one on the overlay's own click-through checkbox) fall straight
// through to whatever is behind it. So the checkbox alone can never turn click-through back
// off once it's on — this global shortcut is the actual, always-available escape hatch,
// registered app-wide (not window-scoped) precisely because a click-through/unfocused
// overlay can't otherwise receive input. Only registered while the overlay window exists,
// so it doesn't claim the combo when the overlay isn't even open.
const CLICK_THROUGH_TOGGLE_ACCELERATOR = 'CommandOrControl+Shift+O'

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
  // Interactive by default (not click-through) — see CLICK_THROUGH_TOGGLE_ACCELERATOR above
  // for why starting click-through would be a dead end. The checkbox in the overlay's own UI
  // is the normal way to opt into click-through once the user is done configuring it.
  clickThroughEnabled = false

  win.on('ready-to-show', () => win.show())
  win.on('closed', () => {
    overlayWindow = null
    persistEnabled(false)
    globalShortcut.unregister(CLICK_THROUGH_TOGGLE_ACCELERATOR)
  })

  if (!globalShortcut.isRegistered(CLICK_THROUGH_TOGGLE_ACCELERATOR)) {
    globalShortcut.register(CLICK_THROUGH_TOGGLE_ACCELERATOR, () => {
      setOverlayClickThrough(!clickThroughEnabled)
    })
  }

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

export function isOverlayClickThrough(): boolean {
  return clickThroughEnabled
}

/**
 * Source of truth lives here, not in the renderer's own component state — it needs to
 * reflect changes from either trigger (the checkbox, or the global shortcut, which can fire
 * while the overlay window isn't even focused), so every change is broadcast to the overlay
 * window's own renderer via IPC rather than assumed to already know.
 */
export function setOverlayClickThrough(clickThrough: boolean): void {
  clickThroughEnabled = clickThrough
  overlayWindow?.setIgnoreMouseEvents(clickThrough, { forward: true })
  overlayWindow?.webContents.send('overlay:clickThroughChanged', clickThrough)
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
  ipcMain.handle('overlay:isClickThrough', () => isOverlayClickThrough())
  ipcMain.handle('overlay:setClickThrough', (_event, clickThrough: boolean) =>
    setOverlayClickThrough(clickThrough)
  )
}
