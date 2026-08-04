import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    // The icon set is deliberately shipped as image files rather than base64
    // (see src/renderer/src/features/basePlanner/icons.ts). Vite's default 4 kB
    // inline threshold would swallow the small building icons back into the JS
    // bundle, so turn inlining off entirely.
    build: {
      assetsInlineLimit: 0
    },
    plugins: [react()]
  }
})
