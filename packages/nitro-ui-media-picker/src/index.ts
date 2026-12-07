import { toImagePickerError } from './errors'
import {
  ImagePicker as NativeImagePicker,
  type NativePickedAsset,
} from './ImagePicker.nitro'
import {
  normalizeCaptureOptions,
  normalizeOptions,
  type CaptureMediaOptions,
  type PickMediaOptions,
} from './options'

export { ImagePickerError, type ImagePickerErrorCode } from './errors'
export type {
  CameraDevice,
  CaptureMediaOptions,
  MediaKind,
  OutputFormat,
  PickMediaOptions,
} from './options'

export interface PickedAsset {
  /** Absolute file path in the app's cache directory. */
  path: string
  /** `file://` URL of `path`. */
  uri: string
  kind: 'image' | 'video'
  mimeType: string
  /** Width in pixels as displayed, with EXIF orientation applied. */
  width: number
  /** Height in pixels as displayed, with EXIF orientation applied. */
  height: number
  /** Size of the written file in bytes. */
  fileSize: number
  fileName: string
  /** Seconds, for videos. */
  duration?: number
  /** Photo library identifier, when the platform exposes one. */
  assetId?: string
  /** EXIF, GPS and TIFF properties, when `includeExif` is set. */
  exif?: Record<string, unknown>
}

export type PickResult =
  { canceled: true; assets: [] } | { canceled: false; assets: PickedAsset[] }

let native: NativeImagePicker | undefined
function picker(): NativeImagePicker {
  native ??= new NativeImagePicker()
  return native
}

function toAsset(asset: NativePickedAsset): PickedAsset {
  return {
    path: asset.path,
    uri: asset.uri,
    kind: asset.kind,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    fileSize: asset.fileSize,
    fileName: asset.fileName,
    duration: asset.kind === 'video' ? asset.duration : undefined,
    assetId: asset.assetId,
    exif:
      asset.exifJson === undefined
        ? undefined
        : (JSON.parse(asset.exifJson) as Record<string, unknown>),
  }
}

/**
 * Opens the system photo picker.
 * Resolves with `{ canceled: true }` when the user closes it without picking.
 */
export async function pickMedia(
  options?: PickMediaOptions
): Promise<PickResult> {
  const nativeOptions = normalizeOptions(options)
  try {
    const result = await picker().pickMedia(nativeOptions)
    if (result.canceled) return { canceled: true, assets: [] }
    return { canceled: false, assets: result.assets.map(toAsset) }
  } catch (error) {
    throw toImagePickerError(error)
  }
}

/**
 * Opens the camera to take one photo or record one video.
 * Resolves with `{ canceled: true }` when the user closes the camera without capturing.
 */
export async function captureMedia(
  options?: CaptureMediaOptions
): Promise<PickResult> {
  const nativeOptions = normalizeCaptureOptions(options)
  try {
    const result = await picker().captureMedia(nativeOptions)
    if (result.canceled) return { canceled: true, assets: [] }
    return { canceled: false, assets: result.assets.map(toAsset) }
  } catch (error) {
    throw toImagePickerError(error)
  }
}

/**
 * A pick that finished after the app's JavaScript went away. On Android, the system can end an app
 * while the photo picker is open; the pick is then completed and kept until this is called.
 * Call it once at startup. When the photo picker of the previous JavaScript is still on screen,
 * it resolves once the user finishes with it. Returns `undefined` when there is none, and always on iOS.
 */
export async function getPendingResult(): Promise<PickResult | undefined> {
  try {
    const result = await picker().getPendingResult()
    if (result === undefined || result.canceled) return undefined
    return { canceled: false, assets: result.assets.map(toAsset) }
  } catch (error) {
    throw toImagePickerError(error)
  }
}

/** Whether the device has a camera to capture with. */
export function isCameraAvailable(): boolean {
  return picker().isCameraAvailable()
}

/** Deletes every file this package wrote to the cache directory. */
export async function clearCache(): Promise<void> {
  try {
    await picker().clearCache()
  } catch (error) {
    throw toImagePickerError(error)
  }
}

/** @internal Runs a copy of an image file through the picker's image processing. Used by on-device tests. */
export async function processFile(
  path: string,
  options?: PickMediaOptions
): Promise<PickedAsset> {
  try {
    return toAsset(await picker().processFile(path, normalizeOptions(options)))
  } catch (error) {
    throw toImagePickerError(error)
  }
}

/** @internal Runs encoded image bytes through the picker's image processing. Used by on-device tests. */
export async function processEncodedImage(
  data: ArrayBuffer,
  fileExtension: string,
  options?: PickMediaOptions
): Promise<PickedAsset> {
  try {
    return toAsset(
      await picker().processEncodedImage(
        data,
        fileExtension,
        normalizeOptions(options)
      )
    )
  } catch (error) {
    throw toImagePickerError(error)
  }
}
