import { describe, expect, it } from 'vitest'
import { Jimp, JimpMime } from 'jimp'
import { cropForRegion, hasCalibration } from '../ocrRegions'

async function makeBlankPng(width: number, height: number): Promise<Uint8Array> {
  const image = new Jimp({ width, height, color: 0x102030ff })
  return new Uint8Array(await image.getBuffer(JimpMime.png))
}

describe('hasCalibration', () => {
  it('is true for the calibrated 5120x1440 corpRequestsPanel region', () => {
    expect(hasCalibration(5120, 1440, 'corpRequestsPanel')).toBe(true)
  })

  it('is false for an uncalibrated resolution', () => {
    expect(hasCalibration(1920, 1080, 'corpRequestsPanel')).toBe(false)
  })
})

describe('cropForRegion', () => {
  it('crops to the calibrated rect for a matching resolution', async () => {
    const bytes = await makeBlankPng(5120, 1440)
    const cropped = await cropForRegion(bytes, 'corpRequestsPanel')
    const image = await Jimp.fromBuffer(Buffer.from(cropped))
    // Calibrated rect is {x0:2205, y0:435, x1:2915, y1:1005} -> 710x570.
    expect(image.bitmap.width).toBe(710)
    expect(image.bitmap.height).toBe(570)
  })

  it('returns the whole image re-encoded, unchanged in content, for an uncalibrated resolution', async () => {
    const bytes = await makeBlankPng(1920, 1080)
    const cropped = await cropForRegion(bytes, 'corpRequestsPanel')
    const image = await Jimp.fromBuffer(Buffer.from(cropped))
    expect(image.bitmap.width).toBe(1920)
    expect(image.bitmap.height).toBe(1080)
  })

  it('crops overlayInventoryPanel to the right quarter of the frame at any resolution', async () => {
    const bytes = await makeBlankPng(1920, 1080)
    const cropped = await cropForRegion(bytes, 'overlayInventoryPanel')
    const image = await Jimp.fromBuffer(Buffer.from(cropped))
    expect(image.bitmap.width).toBe(480) // 1920 * 0.25
    expect(image.bitmap.height).toBe(1080)

    const bytes2 = await makeBlankPng(5120, 1440)
    const cropped2 = await cropForRegion(bytes2, 'overlayInventoryPanel')
    const image2 = await Jimp.fromBuffer(Buffer.from(cropped2))
    expect(image2.bitmap.width).toBe(1280) // 5120 * 0.25
    expect(image2.bitmap.height).toBe(1440)
  })
})
