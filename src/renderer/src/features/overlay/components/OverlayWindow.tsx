import { useEffect, useRef, useState } from 'react'
import { useOverlayStore } from '../store'
import { captureFrame } from '../capture'
import { parseInventorySnapshot } from '../inventoryParsing'
import { allKnownItemNames } from '../../../data/itemInfo'
import type { CaptureSource } from '../types'

const POLL_OPTIONS: { label: string; value: number | null }[] = [
  { label: 'Off', value: null },
  { label: '5s', value: 5000 },
  { label: '10s', value: 10000 },
  { label: '30s', value: 30000 },
  { label: '60s', value: 60000 }
]

/**
 * The overlay's own renderer tree, loaded via ?overlay=1 (see main.tsx) into the second
 * BrowserWindow src/main/overlay.ts creates — a separate window, not a tab in the normal
 * 4-tool app. Interactive (not click-through) by default — a window created click-through
 * has no way to receive the click needed to turn it back off, so click-through is an
 * explicit opt-in via the checkbox below, with Ctrl+Shift+O as a global escape hatch back
 * out of it regardless of focus (see src/main/overlay.ts for why that has to be global).
 */
export default function OverlayWindow(): React.JSX.Element {
  const captureSource = useOverlayStore((s) => s.captureSource)
  const setCaptureSource = useOverlayStore((s) => s.setCaptureSource)
  const pollIntervalMs = useOverlayStore((s) => s.pollIntervalMs)
  const setPollIntervalMs = useOverlayStore((s) => s.setPollIntervalMs)
  const lastSnapshot = useOverlayStore((s) => s.lastSnapshot)
  const setLastSnapshot = useOverlayStore((s) => s.setLastSnapshot)

  const [sources, setSources] = useState<CaptureSource[]>([])
  // Main process is the source of truth (it can change independent of this component, via
  // the global shortcut) — this mirrors it rather than owning it.
  const [clickThrough, setClickThroughState] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Avoids two overlapping captures (a manual click landing mid-poll-tick) racing each other's
  // getUserMedia/OCR calls and clobbering lastSnapshot with whichever finishes second.
  const capturingRef = useRef(false)

  useEffect(() => {
    void refreshSources()
    void window.overlay.isClickThrough().then(setClickThroughState)
    return window.overlay.onClickThroughChanged(setClickThroughState)
  }, [])

  async function refreshSources(): Promise<void> {
    const list = await window.overlay.getSources()
    setSources(list.map((s) => ({ id: s.id, name: s.name })))
  }

  async function runCapture(): Promise<void> {
    if (!captureSource || capturingRef.current) return
    capturingRef.current = true
    setCapturing(true)
    setError(null)
    try {
      const bytes = await captureFrame(captureSource.id)
      // Crops to the right portion of the frame first — when a base building's inventory is
      // open, the game shows the player's own inventory docked left and the interacted
      // building's storage docked right; only the latter is relevant here. See
      // ocrRegions.ts's 'overlayInventoryPanel' branch for the (coarse, resolution-agnostic)
      // heuristic behind this.
      const result = await window.ocr.recognize(bytes, 'overlayInventoryPanel')
      const snapshot = parseInventorySnapshot(result.text, allKnownItemNames(), Date.now())
      setLastSnapshot(snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Capture failed')
    } finally {
      capturingRef.current = false
      setCapturing(false)
    }
  }

  useEffect(() => {
    if (pollIntervalMs === null) return
    const id = setInterval(() => void runCapture(), pollIntervalMs)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollIntervalMs, captureSource])

  function toggleClickThrough(): void {
    // Don't set local state here — main broadcasts the change back via
    // onClickThroughChanged (see the mount effect above), which is the single path that
    // updates this checkbox whether it was this click or the global shortcut that changed it.
    void window.overlay.setClickThrough(!clickThrough)
  }

  return (
    <div className="overlay-root">
      <div className="overlay-drag">
        <span className="overlay-title">SpaceCraft Overlay</span>
        <button
          type="button"
          className="overlay-close-btn"
          title="Close overlay"
          onClick={() => void window.overlay.setVisible(false)}
        >
          ×
        </button>
      </div>

      <div className="overlay-body">
        <label className="overlay-row">
          <span>Source</span>
          <select
            value={captureSource?.id ?? ''}
            onChange={(e) => {
              const chosen = sources.find((s) => s.id === e.target.value) ?? null
              setCaptureSource(chosen)
            }}
          >
            <option value="">Select a source…</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button type="button" className="overlay-btn overlay-btn--icon" title="Refresh sources" onClick={() => void refreshSources()}>
            ↻
          </button>
        </label>

        <label className="overlay-row">
          <span>Poll</span>
          <select
            value={pollIntervalMs ?? ''}
            onChange={(e) => setPollIntervalMs(e.target.value === '' ? null : Number(e.target.value))}
          >
            {POLL_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value ?? ''}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="overlay-row" title="Also toggled by Ctrl+Shift+O, from anywhere — useful once click-through is on and this checkbox can't be clicked anymore.">
          <span>Click-through</span>
          <input type="checkbox" checked={clickThrough} onChange={toggleClickThrough} />
          <span className="overlay-hint">(Ctrl+Shift+O)</span>
        </label>

        <button type="button" className="overlay-btn overlay-btn--primary" disabled={!captureSource || capturing} onClick={() => void runCapture()}>
          {capturing ? 'Capturing…' : 'Capture Now'}
        </button>

        {error && <div className="overlay-error">{error}</div>}

        <div className="overlay-snapshot">
          {lastSnapshot ? (
            <>
              <div className="overlay-snapshot-time">
                Last captured {new Date(lastSnapshot.timestamp).toLocaleTimeString()}
              </div>
              {Object.keys(lastSnapshot.items).length === 0 ? (
                <div className="overlay-snapshot-empty">No recognized items in this frame.</div>
              ) : (
                <ul className="overlay-snapshot-list">
                  {Object.entries(lastSnapshot.items).map(([name, qty]) => (
                    <li key={name}>
                      <span>{name}</span>
                      <span>x{qty}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="overlay-snapshot-empty">No capture yet.</div>
          )}
        </div>
      </div>
    </div>
  )
}
