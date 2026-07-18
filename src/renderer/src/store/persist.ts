import type { StateStorage } from 'zustand/middleware'

/**
 * Adapts the Electron main-process JSON-file store (exposed via preload as
 * window.store) to Zustand's `persist` middleware storage interface, which
 * expects string-keyed get/set/remove. Each Zustand store name maps 1:1 to
 * one JSON file on disk (see src/main/store.ts).
 */
export function createElectronStorage(): StateStorage {
  return {
    getItem: async (name) => {
      const value = await window.store.read(name)
      return value === null || value === undefined ? null : JSON.stringify(value)
    },
    setItem: async (name, value) => {
      await window.store.write(name, JSON.parse(value))
    },
    removeItem: async (name) => {
      await window.store.write(name, null)
    }
  }
}
