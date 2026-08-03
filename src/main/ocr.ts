import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { app } from 'electron'
import Tesseract from 'tesseract.js'
import { Jimp, JimpMime, ResizeStrategy } from 'jimp'
import { cropForRegion, type OcrRegion } from './ocrRegions'

// tesseract.js's own package.json has `export = Tesseract`, a CJS default
// export — `createRequire` locates the bundled @tesseract.js-data/eng
// package on disk so OCR runs fully offline (no CDN fetch of the trained
// data or wasm core, matching the rest of this app's local-only design).
const nodeRequire = createRequire(import.meta.url)
const { createWorker, OEM } = Tesseract

const ENG_LANG_PATH = join(dirname(nodeRequire.resolve('@tesseract.js-data/eng/package.json')), '4.0.0')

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

async function createOcrWorker(): Promise<Tesseract.Worker> {
  const cachePath = join(app.getPath('userData'), 'ocr-cache')
  await mkdir(cachePath, { recursive: true })
  await ensureCachedTrainedData(cachePath)
  return createWorker('eng', OEM.LSTM_ONLY, { langPath: ENG_LANG_PATH, cachePath, gzip: true })
}

// Single persistent worker for one-off/single-image recognition — created
// lazily once and reused for the lifetime of the app.
let workerPromise: ReturnType<typeof createOcrWorker> | null = null
async function getWorker(): Promise<Tesseract.Worker> {
  if (!workerPromise) workerPromise = createOcrWorker()
  return workerPromise
}

// Tesseract's models are tuned for ~300 DPI scanned documents; a raw screen-resolution
// screenshot's UI text is much smaller and denser than that, which is exactly the kind of input
// that trips up digit recognition on tightly-kerned numbers next to icons. Upscaling before
// recognition is a standard, well-documented mitigation for exactly this — pure pixel-level
// preprocessing, no native image library required (jimp is pure JS), which matters here since
// this runs in the packaged app's main process.
//
// Two things this deliberately does NOT do, after a real-world regression: a contrast boost was
// here originally, and the resize used jimp's default (bilinear) interpolation. Both fixed a
// truncated-digit case but then corrupted letter recognition on the same screenshot afterwards
// ("CRYSTALINE FOCUSER" -> "Crystalunefocuser" — a lost word-space plus an i->u substitution is
// the signature of adjacent glyphs blurring into each other, not an isolated misread). Contrast
// clipping is riskier on the finer, more varied strokes of letters than on blockier digits, and
// bicubic interpolation stays sharper than bilinear at the same scale factor, so this keeps only
// the upscale + greyscale (a color->luminance conversion, not spatial, so it doesn't blur
// anything) and switches to bicubic — the least aggressive combination that still addresses the
// original small-digit problem.
const OCR_TARGET_WIDTH = 2400
const OCR_MAX_SCALE = 4

async function preprocessForOcr(imageBytes: Uint8Array): Promise<Buffer> {
  const image = await Jimp.fromBuffer(Buffer.from(imageBytes))
  const scale = Math.min(OCR_MAX_SCALE, Math.max(1, OCR_TARGET_WIDTH / image.bitmap.width))
  if (scale > 1) image.scale({ f: scale, mode: ResizeStrategy.BICUBIC })
  image.greyscale()
  return image.getBuffer(JimpMime.png)
}

export interface OcrWord {
  text: string
  confidence: number
}

export interface OcrResult {
  text: string
  /** Tesseract's own whole-page confidence estimate (0-100). */
  confidence: number
  /** Every recognized word with its own confidence — lets the renderer flag specific low-confidence fields by matching word text against a parsed field's value, rather than trusting the page-level score alone. */
  words: OcrWord[]
  /**
   * Data-URL PNG of exactly what OCR actually read — the region crop (see ocrRegions.ts) when
   * `region` was given, or the whole image re-encoded otherwise. Only set when a `region` was
   * passed to recognizeText/recognizeBatch: without one there's no crop to distinguish from "the
   * original file," so returning it would just duplicate what the renderer already has from the
   * uploaded File object. Lets the review UI preview what was actually OCR'd instead of the raw
   * uploaded screenshot, which could be much larger than the calibrated region actually read.
   */
  croppedImage?: string
}

function toOcrResult(data: Tesseract.Page, croppedImage?: Uint8Array): OcrResult {
  return {
    text: data.text,
    confidence: data.confidence,
    words: data.words.map((w) => ({ text: w.text, confidence: w.confidence })),
    ...(croppedImage && { croppedImage: `data:image/png;base64,${Buffer.from(croppedImage).toString('base64')}` })
  }
}

/**
 * Runs OCR on raw image bytes (PNG/JPEG/etc.) and returns the recognized text plus
 * confidence data. `region`, when given, crops to a known UI element's screen position
 * before OCR (see ocrRegions.ts) — omitted entirely by default, and by every caller that
 * doesn't know its input is one specific, calibrated screen (e.g. the overlay tool, which
 * OCRs whatever arbitrary source the user picked), so this stays whole-image unless a
 * caller explicitly opts in.
 */
export async function recognizeText(imageBytes: Uint8Array, region?: OcrRegion): Promise<OcrResult> {
  const worker = await getWorker()
  const cropped = region ? await cropForRegion(imageBytes, region) : imageBytes
  const preprocessed = await preprocessForOcr(cropped)
  const { data } = await worker.recognize(preprocessed)
  return toOcrResult(data, region ? cropped : undefined)
}

// Small bounded pool for batch imports (roadmap Item 5) — the single
// persistent worker above serializes everything through one Tesseract
// instance, which is fine for a single screenshot but leaves a multi-image
// import waiting on N sequential recognize() calls. 4 workers is a
// deliberately modest cap: each one holds its own copy of the trained-data
// model in memory, so this isn't "more is free."
const BATCH_POOL_SIZE = 4
let poolPromise: Promise<Tesseract.Worker[]> | null = null
async function getWorkerPool(): Promise<Tesseract.Worker[]> {
  if (!poolPromise) poolPromise = Promise.all(Array.from({ length: BATCH_POOL_SIZE }, () => createOcrWorker()))
  return poolPromise
}

/** A per-image failure within a batch (e.g. a corrupt/unreadable file) — kept separate from a successful OcrResult so one bad image in a batch doesn't lose results for every other image in it. */
export interface OcrError {
  error: string
}

export type OcrBatchEntry = OcrResult | OcrError

export function isOcrError(entry: OcrBatchEntry): entry is OcrError {
  return 'error' in entry
}

/**
 * Recognizes several images concurrently across a small worker pool,
 * returning results in the same order as the input (each pool worker pulls
 * the next unprocessed index off a shared counter, so results land wherever
 * their own slot is regardless of which worker produced them — no separate
 * queue/scheduler needed). Falls back to the single persistent worker for
 * 0 or 1 images, since spinning up the pool has no benefit there.
 *
 * A failure on one image (e.g. Jimp can't decode a corrupt/non-image file)
 * is caught per-image rather than left to reject the whole Promise.all —
 * otherwise one bad file in a multi-file selection would silently discard
 * every other image's already-completed OCR results too.
 */
export async function recognizeBatch(imagesBytes: Uint8Array[], region?: OcrRegion): Promise<OcrBatchEntry[]> {
  if (imagesBytes.length === 0) return []
  if (imagesBytes.length === 1) {
    try {
      return [await recognizeText(imagesBytes[0], region)]
    } catch (err) {
      return [{ error: (err as Error).message }]
    }
  }
  const pool = await getWorkerPool()
  const results: OcrBatchEntry[] = new Array(imagesBytes.length)
  let nextIndex = 0
  async function runOn(worker: Tesseract.Worker): Promise<void> {
    while (nextIndex < imagesBytes.length) {
      const i = nextIndex++
      try {
        const cropped = region ? await cropForRegion(imagesBytes[i], region) : imagesBytes[i]
        const preprocessed = await preprocessForOcr(cropped)
        const { data } = await worker.recognize(preprocessed)
        results[i] = toOcrResult(data, region ? cropped : undefined)
      } catch (err) {
        results[i] = { error: (err as Error).message }
      }
    }
  }
  await Promise.all(pool.map(runOn))
  return results
}
