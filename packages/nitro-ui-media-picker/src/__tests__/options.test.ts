import { describe, expect, test } from 'bun:test'
import { ImagePickerError, toImagePickerError } from '../errors'
import { normalizeCaptureOptions, normalizeOptions } from '../options'

describe('normalizeOptions', () => {
  test('fills defaults for a single image pick', () => {
    expect(normalizeOptions()).toEqual({
      mediaKinds: ['image'],
      selectionLimit: 1,
      orderedSelection: false,
      maxWidth: 0,
      maxHeight: 0,
      quality: 0.8,
      format: 'original',
      includeExif: false,
    })
  })

  test('removes duplicate media kinds', () => {
    expect(
      normalizeOptions({ mediaKinds: ['image', 'video', 'image'] }).mediaKinds
    ).toEqual(['image', 'video'])
  })

  test('accepts 0 as an unlimited selection', () => {
    expect(normalizeOptions({ selectionLimit: 0 }).selectionLimit).toBe(0)
  })

  test.each([
    [{ mediaKinds: [] }, 'mediaKinds'],
    [{ mediaKinds: ['gif'] as never }, 'media kind'],
    [{ selectionLimit: -1 }, 'selectionLimit'],
    [{ selectionLimit: 1.5 }, 'selectionLimit'],
    [{ quality: 1.2 }, 'quality'],
    [{ quality: Number.NaN }, 'quality'],
    [{ maxWidth: -10 }, 'maxWidth'],
    [{ maxHeight: Number.POSITIVE_INFINITY }, 'maxHeight'],
    [{ format: 'webp' as never }, 'format'],
  ])('rejects %p', (options, field) => {
    let error: unknown
    try {
      normalizeOptions(options)
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(ImagePickerError)
    expect((error as ImagePickerError).code).toBe('E_INVALID_OPTIONS')
    expect((error as ImagePickerError).message).toContain(field)
  })
})

describe('toImagePickerError', () => {
  test('reads the code a native error carries', () => {
    const error = toImagePickerError(
      new Error('E_BUSY: Another picker is already open')
    )
    expect(error.code).toBe('E_BUSY')
    expect(error.message).toBe('Another picker is already open')
  })

  test('finds the code behind a prefix the bridge adds', () => {
    expect(
      toImagePickerError(
        new Error('Error: E_PROCESSING_FAILED: The image could not be encoded')
      ).code
    ).toBe('E_PROCESSING_FAILED')
  })

  test('falls back to E_UNKNOWN for other errors', () => {
    const error = toImagePickerError(new Error('E_SOMETHING_ELSE: nope'))
    expect(error.code).toBe('E_UNKNOWN')
    expect(error.message).toBe('E_SOMETHING_ELSE: nope')
  })
})

describe('normalizeCaptureOptions', () => {
  test('defaults to a photo from the back camera, with the picker defaults for processing', () => {
    expect(normalizeCaptureOptions()).toEqual({
      kind: 'image',
      camera: 'back',
      maxDuration: 0,
      maxWidth: 0,
      maxHeight: 0,
      quality: 0.8,
      format: 'original',
      includeExif: false,
    })
  })

  test('passes a video request through', () => {
    const options = normalizeCaptureOptions({
      kind: 'video',
      camera: 'front',
      maxDuration: 15,
    })
    expect(options.kind).toBe('video')
    expect(options.camera).toBe('front')
    expect(options.maxDuration).toBe(15)
  })

  test('rejects bad values with E_INVALID_OPTIONS', () => {
    for (const bad of [
      { maxDuration: -1 },
      { maxDuration: Number.NaN },
      { camera: 'side' },
      { kind: 'audio' },
      { quality: 2 },
      { format: 'gif' },
    ]) {
      expect(() => normalizeCaptureOptions(bad as never)).toThrow(
        ImagePickerError
      )
    }
  })
})
