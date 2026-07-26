import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { createElectronStorage } from '../../store/persist'
import type { OverlayState } from './types'

/**
 * Owns only the overlay window's own operational settings/results
 * (pollIntervalMs, captureSource, lastSnapshot), persisted to overlay.json.
 * Deliberately does NOT include the "is the overlay window open" flag —
 * that's main-owned (src/main/overlay.ts, its own overlay-window.json) so
 * this store, which is only ever mounted inside the overlay window itself,
 * never races the main window over who last wrote which file: each
 * STORE_FILES entry in this app has exactly one writer, and splitting these
 * two concerns into two files is what keeps that true here.
 */
function freshState(): Pick<OverlayState, 'pollIntervalMs' | 'captureSource' | 'lastSnapshot'> {
  return { pollIntervalMs: null, captureSource: null, lastSnapshot: null }
}

export const useOverlayStore = create<OverlayState>()(
  persist(
    (set) => ({
      hydrated: false,
      ...freshState(),
      setPollIntervalMs: (value) => set({ pollIntervalMs: value }),
      setCaptureSource: (source) => set({ captureSource: source }),
      setLastSnapshot: (snapshot) => set({ lastSnapshot: snapshot })
    }),
    {
      name: 'overlay',
      storage: createJSONStorage(createElectronStorage),
      partialize: (s) => ({
        pollIntervalMs: s.pollIntervalMs,
        captureSource: s.captureSource,
        lastSnapshot: s.lastSnapshot
      }),
      merge: (persisted, current) => {
        const incoming = persisted as Partial<OverlayState> | undefined
        return { ...current, ...freshState(), ...incoming, hydrated: true }
      }
    }
  )
)
