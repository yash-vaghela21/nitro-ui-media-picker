import { afterAll, describe, expect, it } from 'nitro-ui-harness'
import { ImageFactory } from 'nitro-ui-renderer/hybrids'
import {
  clearCache,
  ImagePickerError,
  processEncodedImage,
  processFile,
} from 'nitro-ui-media-picker'
import {
  NOISY_JPEG_BASE64,
  ORIENTED_JPEG_BASE64,
  TRANSPARENT_PNG_BASE64,
} from './fixtures'
import { base64ToArrayBuffer, blankJpeg, readPixel } from './pixels'

const orientedJpeg = () => base64ToArrayBuffer(ORIENTED_JPEG_BASE64)
const transparentPng = () => base64ToArrayBuffer(TRANSPARENT_PNG_BASE64)

describe('image processing', () => {
  afterAll(async () => {
    await clearCache()
  })

  it('keeps the original file untouched when nothing is requested', async () => {
    const input = orientedJpeg()
    const asset = await processEncodedImage(input, 'jpg')
    expect(asset.kind).toBe('image')
    expect(asset.mimeType).toBe('image/jpeg')
    expect(asset.fileSize).toBe(input.byteLength)
    expect(asset.path.startsWith('/')).toBe(true)
    expect(asset.uri).toBe(`file://${asset.path}`)
  })

  it('reports the displayed size, with EXIF orientation applied', async () => {
    const asset = await processEncodedImage(orientedJpeg(), 'jpg')
    expect(asset.width).toBe(20)
    expect(asset.height).toBe(40)
  })

  it('rotates the pixels when it re-encodes, so the output needs no orientation tag', async () => {
    const asset = await processEncodedImage(orientedJpeg(), 'jpg', {
      format: 'png',
    })
    expect(asset.mimeType).toBe('image/png')
    expect(asset.width).toBe(20)
    expect(asset.height).toBe(40)
    const image = await ImageFactory.loadFromFileAsync(asset.path)
    expect(image.width).toBe(20)
    expect(image.height).toBe(40)
    // Stored left half red, right half blue; orientation 6 turns it 90 degrees clockwise.
    const top = await readPixel(asset.path, 10, 5)
    const bottom = await readPixel(asset.path, 10, 34)
    expect(top.r).toBeGreaterThan(200)
    expect(top.b).toBeLessThan(60)
    expect(bottom.b).toBeGreaterThan(200)
    expect(bottom.r).toBeLessThan(60)
  })

  it('scales down to fit maxWidth, keeping the aspect ratio', async () => {
    const asset = await processEncodedImage(blankJpeg(4000, 3000), 'jpg', {
      maxWidth: 1000,
    })
    expect(asset.width).toBe(1000)
    expect(asset.height).toBe(750)
  })

  it('scales down to fit maxHeight', async () => {
    const asset = await processEncodedImage(blankJpeg(4000, 3000), 'jpg', {
      maxHeight: 500,
    })
    expect(Math.abs(asset.width - 667)).toBeLessThanOrEqual(1)
    expect(asset.height).toBe(500)
  })

  it('fits both limits at once', async () => {
    const asset = await processEncodedImage(blankJpeg(4000, 3000), 'jpg', {
      maxWidth: 800,
      maxHeight: 800,
    })
    expect(asset.width).toBe(800)
    expect(asset.height).toBe(600)
  })

  it('never scales up', async () => {
    const input = blankJpeg(300, 200)
    const asset = await processEncodedImage(input, 'jpg', {
      maxWidth: 3000,
      maxHeight: 3000,
    })
    expect(asset.width).toBe(300)
    expect(asset.height).toBe(200)
    expect(asset.fileSize).toBe(input.byteLength)
  })

  it('writes smaller files at lower quality', async () => {
    const input = base64ToArrayBuffer(NOISY_JPEG_BASE64)
    const high = await processEncodedImage(input, 'jpg', {
      format: 'jpeg',
      quality: 0.95,
    })
    const low = await processEncodedImage(input, 'jpg', {
      format: 'jpeg',
      quality: 0.2,
    })
    expect(low.fileSize).toBeLessThan(high.fileSize * 0.6)
  })

  it('keeps transparency when it resizes a PNG in its original format', async () => {
    const asset = await processEncodedImage(transparentPng(), 'png', {
      maxWidth: 15,
    })
    expect(asset.mimeType).toBe('image/png')
    expect(asset.width).toBe(15)
    expect(asset.height).toBe(5)
    const opaque = await readPixel(asset.path, 2, 2)
    const clear = await readPixel(asset.path, 12, 2)
    expect(opaque.a).toBe(255)
    expect(clear.a).toBeLessThan(10)
  })

  it('encodes HEIC, or JPEG where the device cannot write HEIC', async () => {
    const asset = await processEncodedImage(blankJpeg(400, 300), 'jpg', {
      format: 'heic',
    })
    expect(['image/heic', 'image/jpeg']).toContain(asset.mimeType)
    expect(asset.width).toBe(400)
    expect(asset.height).toBe(300)
  })

  it('returns no metadata unless asked', async () => {
    const asset = await processEncodedImage(orientedJpeg(), 'jpg')
    expect(asset.exif).toBeUndefined()
  })

  it('returns EXIF and GPS metadata when asked', async () => {
    const asset = await processEncodedImage(orientedJpeg(), 'jpg', {
      includeExif: true,
    })
    expect(asset.exif).toBeDefined()
    expect(asset.exif!['Orientation']).toBe(6)
    expect(asset.exif!['{GPS}']).toBeDefined()
    expect((asset.exif!['{TIFF}'] as Record<string, unknown>)['Make']).toBe(
      'NitroTestCam'
    )
  })

  it('strips location from re-encoded files unless metadata is requested', async () => {
    const reencoded = await processEncodedImage(orientedJpeg(), 'jpg', {
      format: 'jpeg',
    })
    const reread = await processFile(reencoded.path, { includeExif: true })
    expect(reread.exif!['{GPS}']).toBeUndefined()
  })

  it('keeps location in re-encoded files when metadata is requested, with orientation reset', async () => {
    const reencoded = await processEncodedImage(orientedJpeg(), 'jpg', {
      format: 'jpeg',
      includeExif: true,
    })
    const reread = await processFile(reencoded.path, { includeExif: true })
    expect(reread.exif!['{GPS}']).toBeDefined()
    expect(reread.exif!['Orientation'] ?? 1).toBe(1)
  })

  it('rejects bytes that are not an image', async () => {
    const garbage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer
    let error: unknown
    try {
      await processEncodedImage(garbage, 'jpg')
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(ImagePickerError)
    expect((error as ImagePickerError).code).toBe('E_PROCESSING_FAILED')
  })

  it('rejects invalid options before reaching native code', async () => {
    let error: unknown
    try {
      await processEncodedImage(orientedJpeg(), 'jpg', { quality: 2 })
    } catch (caught) {
      error = caught
    }
    expect((error as ImagePickerError).code).toBe('E_INVALID_OPTIONS')
  })

  it('processes a copy of a file and leaves the original alone', async () => {
    const original = await processEncodedImage(orientedJpeg(), 'jpg')
    const processed = await processFile(original.path, { format: 'png' })
    expect(processed.path).not.toBe(original.path)
    expect(processed.mimeType).toBe('image/png')
    const untouched = await processFile(original.path)
    expect(untouched.fileSize).toBe(original.fileSize)
  })

  it('deletes its files when the cache is cleared', async () => {
    const asset = await processEncodedImage(orientedJpeg(), 'jpg')
    await clearCache()
    let failed = false
    try {
      await ImageFactory.loadFromFileAsync(asset.path)
    } catch {
      failed = true
    }
    expect(failed).toBe(true)
  })
})
