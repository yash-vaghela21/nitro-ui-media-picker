import { describe, expect, it } from 'nitro-ui-harness'
import {
  captureMedia,
  getPendingResult,
  isCameraAvailable,
  pickMedia,
  ImagePickerError,
} from 'nitro-ui-media-picker'

describe('nitro-ui-media-picker API', () => {
  it('reports camera availability as a boolean', () => {
    expect(typeof isCameraAvailable()).toBe('boolean')
  })

  it('rejects invalid options without opening the picker', async () => {
    let error: unknown
    try {
      await pickMedia({ selectionLimit: -1 })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(ImagePickerError)
    expect((error as ImagePickerError).code).toBe('E_INVALID_OPTIONS')
  })

  it('rejects invalid capture options without opening the camera', async () => {
    const codes: string[] = []
    for (const options of [
      { maxDuration: -1 },
      { quality: 3 },
      { camera: 'side' as 'back' },
      { kind: 'audio' as 'image' },
    ]) {
      try {
        await captureMedia(options)
        codes.push('resolved')
      } catch (caught) {
        codes.push(
          caught instanceof ImagePickerError ? caught.code : 'E_UNKNOWN'
        )
      }
    }
    expect(codes).toEqual([
      'E_INVALID_OPTIONS',
      'E_INVALID_OPTIONS',
      'E_INVALID_OPTIONS',
      'E_INVALID_OPTIONS',
    ])
  })

  it('has no pending result when no pick outlived the app', async () => {
    expect(await getPendingResult()).toBeUndefined()
  })
})
