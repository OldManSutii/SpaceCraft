import { app, shell, BrowserWindow, ipcMain, globalShortcut } from 'electron'
import { join } from 'node:path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { readStore, writeStore, type StoreName } from './store'
import { loadWindowBounds, trackWindowBounds } from './windowState'
import { recognizeText, recognizeBatch } from './ocr'
import type { OcrRegion } from './ocrRegions'
import { registerOverlayIpc, restoreOverlayIfEnabled, setOverlayVisible } from './overlay'
import icon from '../../resources/icon.png?asset'

async function createWindow(): Promise<void> {
  const bounds = await loadWindowBounds()

  const mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 1000,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false
    }
  })

  if (bounds.isMaximized) mainWindow.maximize()
  trackWindowBounds(mainWindow)

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // The overlay is a companion to the main window, not an independent app surface — close it
  // when the main window closes so it can't outlive it and leave a windowless main process
  // running behind window-all-closed (which only fires once every window is gone).
  mainWindow.on('closed', () => {
    setOverlayVisible(false)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.spacecraft.toolbox')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.handle('store:read', (_event, name: StoreName) => readStore(name))
  ipcMain.handle('store:write', (_event, name: StoreName, data: unknown) =>
    writeStore(name, data)
  )
  ipcMain.handle('ocr:recognize', (_event, imageBytes: Uint8Array, region?: OcrRegion) =>
    recognizeText(imageBytes, region)
  )
  ipcMain.handle('ocr:recognizeBatch', (_event, imagesBytes: Uint8Array[], region?: OcrRegion) =>
    recognizeBatch(imagesBytes, region)
  )
  registerOverlayIpc()

  createWindow()
  restoreOverlayIfEnabled()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// Belt-and-suspenders: src/main/overlay.ts already unregisters its click-through-toggle
// global shortcut when the overlay window closes, but a global OS-level key hook is worth
// explicitly releasing on process exit too rather than trusting it's always reached that path.
app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})
