import { screen, type BrowserWindow } from 'electron'
import { readStore, writeStore } from './store'

export interface WindowBounds {
  x?: number
  y?: number
  width: number
  height: number
  isMaximized?: boolean
}

const DEFAULT_BOUNDS: WindowBounds = { width: 1400, height: 900 }

function isOnScreen(x: number, y: number): boolean {
  return screen.getAllDisplays().some((d) => x >= d.bounds.x && x < d.bounds.x + d.bounds.width && y >= d.bounds.y && y < d.bounds.y + d.bounds.height)
}

/**
 * Loads the last-saved window position/size, so resizing the app once makes
 * it open at that size from then on — no need to hardcode a default that
 * suits every monitor. Falls back to DEFAULT_BOUNDS on first run, and drops
 * a saved (x, y) that's no longer on any connected display (e.g. an external
 * monitor got unplugged) so the window doesn't open off-screen.
 */
export async function loadWindowBounds(): Promise<WindowBounds> {
  let saved: WindowBounds | null = null
  try {
    saved = (await readStore('windowState')) as WindowBounds | null
  } catch {
    // corrupt or unreadable file — fall through to defaults rather than block the window from ever opening
  }
  if (!saved || !saved.width || !saved.height) return DEFAULT_BOUNDS
  if (saved.x === undefined || saved.y === undefined || !isOnScreen(saved.x, saved.y)) {
    return { ...saved, x: undefined, y: undefined }
  }
  return saved
}

/** Persists the window's bounds (debounced) whenever it's moved, resized, or closed. */
export function trackWindowBounds(win: BrowserWindow): void {
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  function save(): void {
    const isMaximized = win.isMaximized()
    // getBounds() while maximized reports the maximized size, not the
    // restored size — keep whatever restored bounds were already saved
    // rather than clobbering them with the maximized dimensions.
    if (isMaximized) {
      readStore('windowState').then((prev) => {
        const p = prev as WindowBounds | null
        writeStore('windowState', { ...(p ?? DEFAULT_BOUNDS), isMaximized: true })
      })
      return
    }
    const b = win.getBounds()
    writeStore('windowState', { x: b.x, y: b.y, width: b.width, height: b.height, isMaximized: false })
  }

  function scheduleSave(): void {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(save, 400)
  }

  win.on('resize', scheduleSave)
  win.on('move', scheduleSave)
  win.on('close', () => {
    if (saveTimer) clearTimeout(saveTimer)
    save()
  })
}
