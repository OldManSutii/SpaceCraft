import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { app } from 'electron'
import Tesseract from 'tesseract.js'

// tesseract.js's own package.json has `export = Tesseract`, a CJS default
// export — `createRequire` locates the bundled @tesseract.js-data/eng
// package on disk so OCR runs fully offline (no CDN fetch of the trained
// data or wasm core, matching the rest of this app's local-only design).
const nodeRequire = createRequire(import.meta.url)
const { createWorker, OEM } = Tesseract

const ENG_LANG_PATH = join(dirname(nodeRequire.resolve('@tesseract.js-data/eng/package.json')), '4.0.0')

let workerPromise: ReturnType<typeof createWorker> | null = null

async function getWorker(): ReturnType<typeof createWorker> {
  if (!workerPromise) {
    const cachePath = join(app.getPath('userData'), 'ocr-cache')
    await mkdir(cachePath, { recursive: true })
    workerPromise = createWorker('eng', OEM.LSTM_ONLY, { langPath: ENG_LANG_PATH, cachePath, gzip: true })
  }
  return workerPromise
}

/** Runs OCR on raw image bytes (PNG/JPEG/etc.) and returns the recognized text. */
export async function recognizeText(imageBytes: Uint8Array): Promise<string> {
  const worker = await getWorker()
  const { data } = await worker.recognize(Buffer.from(imageBytes))
  return data.text
}
