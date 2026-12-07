import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/ImagePicker'

/** The kinds of media the picker offers. */
export type NativeMediaKind = 'image' | 'video'

/**
 * How picked images are written:
 * - `original`: the original file, untouched, when no resizing is requested.
 * - `jpeg` / `png` / `heic`: re-encoded, with EXIF orientation applied to the pixels.
 */
export type NativeOutputFormat = 'original' | 'jpeg' | 'png' | 'heic'

export interface NativePickOptions {
  mediaKinds: NativeMediaKind[]
  /** 0 allows any number of items. */
  selectionLimit: number
  orderedSelection: boolean
  /** 0 means no limit. */
  maxWidth: number
  /** 0 means no limit. */
  maxHeight: number
  /** 0...1, used when re-encoding. */
  quality: number
  format: NativeOutputFormat
  includeExif: boolean
}

/** Which camera to start with. The user can still switch where the camera app allows it. */
export type NativeCameraDevice = 'back' | 'front'

export interface NativeCaptureOptions {
  kind: NativeMediaKind
  camera: NativeCameraDevice
  /** Seconds, for video. 0 means no limit. */
  maxDuration: number
  /** 0 means no limit. */
  maxWidth: number
  /** 0 means no limit. */
  maxHeight: number
  /** 0...1, used when re-encoding. */
  quality: number
  format: NativeOutputFormat
  includeExif: boolean
}

export interface NativePickedAsset {
  /** Absolute file path in the app's cache directory. */
  path: string
  /** `file://` URL of `path`. */
  uri: string
  kind: NativeMediaKind
  mimeType: string
  /** Width in pixels, as displayed (EXIF orientation applied). */
  width: number
  /** Height in pixels, as displayed (EXIF orientation applied). */
  height: number
  /** Size of the written file in bytes. */
  fileSize: number
  fileName: string
  /** Seconds, for videos; 0 for images. */
  duration: number
  /** Photo library identifier, when the platform exposes one. */
  assetId?: string
  /** EXIF and other image properties as a JSON object string, when requested. */
  exifJson?: string
}

export interface NativePickResult {
  canceled: boolean
  assets: NativePickedAsset[]
}

@iOS({ language: 'swift', implementation: { className: 'HybridImagePicker' } })
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridImagePicker' },
})
export declare class ImagePicker extends HybridObject {
  public constructor()

  /** Whether this device has a camera the picker can capture with. */
  isCameraAvailable(): boolean

  /** Opens the system photo picker. Rejects with `E_BUSY` while another picker is open. */
  pickMedia(options: NativePickOptions): Promise<NativePickResult>

  /**
   * Opens the camera to take one photo or record one video.
   * Rejects with `E_CAMERA_UNAVAILABLE` without a camera and `E_PERMISSION_DENIED` when access is refused.
   */
  captureMedia(options: NativeCaptureOptions): Promise<NativePickResult>

  /**
   * A pick that finished after the app's JavaScript went away, for example when Android ended the
   * app while the picker was open. Returns it once, then forgets it. Always empty on iOS.
   */
  getPendingResult(): Promise<NativePickResult | undefined>

  /** Deletes every file this package wrote to the cache directory. */
  clearCache(): Promise<void>

  /**
   * Runs encoded image bytes through the same processing as a picked image.
   * Used by the package's on-device tests.
   */
  processEncodedImage(
    data: ArrayBuffer,
    fileExtension: string,
    options: NativePickOptions
  ): Promise<NativePickedAsset>

  /**
   * Copies an image file and runs the copy through the same processing as a picked image.
   * The original is never changed. Used by the package's on-device tests.
   */
  processFile(
    path: string,
    options: NativePickOptions
  ): Promise<NativePickedAsset>
}
