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
 * 4-tool app. Click-through by default (set in src/main/overlay.ts); the checkbox below
 * flips that off so the buttons/select here are actually clickable.
 */
export default function OverlayWindow(): React.JSX.Element {
  const captureSource = useOverlayStore((s) => s.captureSource)
  const setCaptureSource = useOverlayStore((s) => s.setCaptureSource)
  const pollIntervalMs = useOverlayStore((s) => s.pollIntervalMs)
  const setPollIntervalMs = useOverlayStore((s) => s.setPollIntervalMs)
  const lastSnapshot = useOverlayStore((s) => s.lastSnapshot)
  const setLastSnapshot = useOverlayStore((s) => s.setLastSnapshot)

  const [sources, setSources] = useState<CaptureSource[]>([])
  const [clickThrough, setClickThrough] = useState(true)
  const [capturing, setCapturing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Avoids two overlapping captures (a manual click landing mid-poll-tick) racing each other's
  // getUserMedia/OCR calls and clobbering lastSnapshot with whichever finishes second.
  const capturingRef = useRef(false)

  useEffect(() => {
    void refreshSources()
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
      const result = await window.ocr.recognize(bytes)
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
    const next = !clickThrough
    setClickThrough(next)
    void window.overlay.setClickThrough(next)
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

        <label className="overlay-row">
          <span>Click-through</span>
          <input type="checkbox" checked={clickThrough} onChange={toggleClickThrough} />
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
