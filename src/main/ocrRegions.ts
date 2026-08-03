import { Jimp, JimpMime } from 'jimp'

export interface PixelRect {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Named crop targets — one entry per distinct known screen region across every OCR-driven feature. Kept as an explicit union rather than a free string so a typo in a call site fails typecheck instead of silently OCR-ing the whole image. */
export type OcrRegion = 'corpRequestsPanel' | 'overlayInventoryPanel'

/** Right-edge fraction of the frame kept for 'overlayInventoryPanel' — see cropForRegion's comment on that branch for why this is a coarse, resolution-independent heuristic rather than an exact per-resolution PixelRect. */
const OVERLAY_INVENTORY_PANEL_RIGHT_FRACTION = 0.25

interface ResolutionCalibration {
  width: number
  height: number
  regions: Partial<Record<OcrRegion, PixelRect>>
}

/**
 * Calibrated by pixel-analyzing 5 real 5120x1440 screenshots of the Corp Requests panel
 * across different content states (an exact 2-card fit, and three different 3-card
 * scrolled states up to 6 items in one card) — the panel's border sat at identical x
 * bounds in every single one (2210-2909), and a vertically centered, content-dependent
 * height capped at a real maximum (443-996, center 719.5, matching this resolution's own
 * screen-center of 720) once there was more content than fit. A small margin is added on
 * every side beyond the measured border.
 *
 * Deliberately a lookup table keyed to exact, verified resolutions rather than a scaling
 * formula (e.g. "crop is always this fraction of screen size" or "always this many pixels
 * from center") — either assumption is plausible but neither has a second data point to
 * confirm it, and guessing wrong would silently clip real request text. An uncalibrated
 * resolution falls back to whole-image OCR (see cropForRegion below) rather than a formula
 * nobody has verified.
 */
const CALIBRATIONS: ResolutionCalibration[] = [
  {
    width: 5120,
    height: 1440,
    regions: { corpRequestsPanel: { x0: 2205, y0: 435, x1: 2915, y1: 1005 } }
  }
]

function calibrationFor(width: number, height: number): ResolutionCalibration | undefined {
  return CALIBRATIONS.find((c) => c.width === width && c.height === height)
}

/** True if `region` has real calibration data for the given capture resolution — lets callers report "no crop applied, unrecognized resolution" distinctly from a genuine crop. */
export function hasCalibration(width: number, height: number, region: OcrRegion): boolean {
  return !!calibrationFor(width, height)?.regions[region]
}

/**
 * Crops `imageBytes` to the named region if (and only if) the image's own pixel
 * dimensions exactly match a calibrated resolution — read directly off the decoded image,
 * never assumed from a setting, since the bytes are already self-describing and a wrong
 * assumption here would risk silently clipping real content. Re-encodes the whole image as PNG
 * unchanged for any resolution without calibration data, so an uncalibrated capture still gets
 * full whole-image OCR exactly as it did before region cropping existed — always returning real
 * PNG bytes either way (rather than passing through the original bytes verbatim) means callers can
 * treat the result as a normalized preview image without needing to know the input's original
 * format or whether a crop actually happened.
 */
export async function cropForRegion(imageBytes: Uint8Array, region: OcrRegion): Promise<Uint8Array> {
  const image = await Jimp.fromBuffer(Buffer.from(imageBytes))

  if (region === 'overlayInventoryPanel') {
    // Coarse, resolution-independent heuristic — NOT a per-resolution pixel calibration
    // like corpRequestsPanel below. When a base building's inventory is open, the game
    // splits the screen into two side-by-side panels: "Your Inventory" docked left (the
    // player's own inventory — not what this feature wants) and the interacted building's
    // own storage docked right. Two real screenshots (a Warehouse and a Base Command
    // Center) confirmed both panels sit at the far screen edges with a wide empty gap
    // between them, so keeping just the right quarter of the frame reliably excludes the
    // personal-inventory panel without needing an exact crop box tied to one specific
    // resolution. The building panel's own header content above "Storage" (logistics
    // controls, energy management, ...) varies per building type and isn't cropped out
    // separately — it's harmless, since parseInventorySnapshot() only keeps lines that
    // match a known item name anyway. Revisit with full-resolution screenshots + a stated
    // capture resolution (as corpRequestsPanel had) if this needs tightening further.
    const width = image.bitmap.width
    const height = image.bitmap.height
    const x0 = Math.round(width * (1 - OVERLAY_INVENTORY_PANEL_RIGHT_FRACTION))
    image.crop({ x: x0, y: 0, w: width - x0, h: height })
    return new Uint8Array(await image.getBuffer(JimpMime.png))
  }

  const rect = calibrationFor(image.bitmap.width, image.bitmap.height)?.regions[region]
  if (rect) image.crop({ x: rect.x0, y: rect.y0, w: rect.x1 - rect.x0, h: rect.y1 - rect.y0 })
  return new Uint8Array(await image.getBuffer(JimpMime.png))
}
