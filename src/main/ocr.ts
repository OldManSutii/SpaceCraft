import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { app } from 'electron'
import Tesseract from 'tesseract.js'
import { Jimp, JimpMime } from 'jimp'

// tesseract.js's own package.json has `export = Tesseract`, a CJS default
// export — `createRequire` locates the bundled @tesseract.js-data/eng
// package on disk so OCR runs fully offline (no CDN fetch of the trained
// data or wasm core, matching the rest of this app's local-only design).
const nodeRequire = createRequire(import.meta.url)
const { createWorker, OEM } = Tesseract

const ENG_LANG_PATH = join(dirname(nodeRequire.resolve('@tesseract.js-data/eng/package.json')), '4.0.0')

let workerPromise: ReturnType<typeof createWorker> | null = null

/**
 * tesseract.js's `is-electron`-based environment detection reports this
 * process (Electron's main process, which is genuine Node.js) as
 * `'electron'` rather than `'node'` — and its language-loading code only
 * special-cases `'node'` for "read langPath as a local filesystem path",
 * treating anything else (including our real Windows/Mac/Linux absolute
 * path) as a URL to `fetch()` instead. That surfaces as `TypeError: Only
 * absolute URLs are supported` the moment recognize() is first called.
 *
 * Rather than patching a third-party dependency, this sidesteps the buggy
 * branch entirely: tesseract.js always checks its own decompressed-data
 * cache *before* attempting to resolve langPath at all, so pre-seeding
 * that cache here means the buggy code path is simply never reached.
 */
async function ensureCachedTrainedData(cachePath: string): Promise<void> {
  const cacheFile = join(cachePath, 'eng.traineddata')
  try {
    await readFile(cacheFile)
    return
  } catch {
    // not cached yet — fall through and seed it
  }
  const gz = await readFile(join(ENG_LANG_PATH, 'eng.traineddata.gz'))
  await writeFile(cacheFile, gunzipSync(gz))
}

async function getWorker(): ReturnType<typeof createWorker> {
  if (!workerPromise) {
    const cachePath = join(app.getPath('userData'), 'ocr-cache')
    await mkdir(cachePath, { recursive: true })
    await ensureCachedTrainedData(cachePath)
    workerPromise = createWorker('eng', OEM.LSTM_ONLY, { langPath: ENG_LANG_PATH, cachePath, gzip: true })
  }
  return workerPromise
}

// Tesseract's models are tuned for ~300 DPI scanned documents; a raw screen-resolution
// screenshot's UI text is much smaller and denser than that, which is exactly the kind of input
// that trips up digit recognition on tightly-kerned numbers next to icons. Upscaling (bilinear)
// plus a mild contrast boost before recognition is a standard, well-documented mitigation for
// exactly this — pure pixel-level preprocessing, no native image library required (jimp is pure
// JS), which matters here since this runs in the packaged app's main process.
const OCR_TARGET_WIDTH = 2400
const OCR_MAX_SCALE = 4

async function preprocessForOcr(imageBytes: Uint8Array): Promise<Buffer> {
  const image = await Jimp.fromBuffer(Buffer.from(imageBytes))
  const scale = Math.min(OCR_MAX_SCALE, Math.max(1, OCR_TARGET_WIDTH / image.bitmap.width))
  if (scale > 1) image.scale(scale)
  image.greyscale().contrast(0.2)
  return image.getBuffer(JimpMime.png)
}

/** Runs OCR on raw image bytes (PNG/JPEG/etc.) and returns the recognized text. */
export async function recognizeText(imageBytes: Uint8Array): Promise<string> {
  const worker = await getWorker()
  const preprocessed = await preprocessForOcr(imageBytes)
  const { data } = await worker.recognize(preprocessed)
  return data.text
}
