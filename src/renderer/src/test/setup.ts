// Minimal stand-in for the Electron preload bridge (see src/preload/index.ts),
// which isn't present under jsdom. Individual tests that care about
// persistence override window.store themselves; this default just keeps
// zustand's persist middleware from throwing during store initialization.
window.store = {
  read: async () => null,
  write: async () => {}
}
