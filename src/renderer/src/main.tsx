import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/700.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import './styles/theme.css'
import './features/overlay/overlay.css'
import App from './App'
import OverlayWindow from './features/overlay/components/OverlayWindow'

// The overlay is a second BrowserWindow (src/main/overlay.ts) loading this same renderer
// bundle with ?overlay=1 appended, rather than a separate vite entry point — simplest way to
// get a second window without a multi-entry build config for what's otherwise a stretch-goal
// utility feature.
const isOverlay = new URLSearchParams(window.location.search).get('overlay') === '1'
if (isOverlay) document.body.classList.add('overlay-mode')

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{isOverlay ? <OverlayWindow /> : <App />}</React.StrictMode>
)
