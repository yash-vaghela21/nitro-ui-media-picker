import { ImagePickerError } from './errors'
import type {
  NativeCameraDevice,
  NativeCaptureOptions,
  NativeMediaKind,
  NativeOutputFormat,
  NativePickOptions,
} from './ImagePicker.nitro'

export type MediaKind = NativeMediaKind
export type OutputFormat = NativeOutputFormat
export type CameraDevice = NativeCameraDevice

export interface PickMediaOptions {
  /** Which media the picker offers. Defaults to `['image']`. */
  mediaKinds?: MediaKind[]
  /** How many items can be picked; `0` allows any number. Defaults to `1`. */
  selectionLimit?: number
  /** Return items in the order the user tapped them. Defaults to `false`. */
  orderedSelection?: boolean
  /** Scale images down to fit this width in pixels. */
  maxWidth?: number
  /** Scale images down to fit this height in pixels. */
  maxHeight?: number
  /** Encoding quality from 0 to 1 when an image is re-encoded. Defaults to `0.8`. */
  quality?: number
  /**
   * `original` keeps the picked file untouched unless it must be resized.
   * The other formats always re-encode. Defaults to `original`.
   */
  format?: OutputFormat
  /** Include EXIF, GPS and TIFF metadata in the result and in re-encoded files. Defaults to `false`. */
  includeExif?: boolean
}

export interface CaptureMediaOptions {
  /** Take a photo or record a video. Defaults to `image`. */
  kind?: MediaKind
  /** The camera to start with. Defaults to `back`. Android camera apps may ignore it. */
  camera?: CameraDevice
  /** Longest video in seconds; `0` means no limit. */
  maxDuration?: number
  /** Scale the photo down to fit this width in pixels. */
  maxWidth?: number
  /** Scale the photo down to fit this height in pixels. */
  maxHeight?: number
  /** Encoding quality from 0 to 1. Defaults to `0.8`. */
  quality?: number
  /** `original` writes the camera's own format (JPEG or HEIC). Defaults to `original`. */
  format?: OutputFormat
  /** Include EXIF metadata in the result and in the written photo. Defaults to `false`. */
  includeExif?: boolean
}

const CAMERAS: readonly CameraDevice[] = ['back', 'front']
const MEDIA_KINDS: readonly MediaKind[] = ['image', 'video']
const FORMATS: readonly OutputFormat[] = ['original', 'jpeg', 'png', 'heic']

function invalid(message: string): never {
  throw new ImagePickerError('E_INVALID_OPTIONS', message)
}

function nonNegative(name: string, value: number | undefined): number {
  if (value === undefined) return 0
  if (!Number.isFinite(value) || value < 0)
    invalid(`${name} must be a number, 0 or more`)
  return value
}

export function normalizeOptions(
  options: PickMediaOptions = {}
): NativePickOptions {
  const mediaKinds = options.mediaKinds ?? ['image']
  if (mediaKinds.length === 0)
    invalid('mediaKinds must contain at least one kind')
  for (const kind of mediaKinds) {
    if (!MEDIA_KINDS.includes(kind))
      invalid(`Unknown media kind "${String(kind)}"`)
  }
  const selectionLimit = options.selectionLimit ?? 1
  if (!Number.isInteger(selectionLimit) || selectionLimit < 0)
    invalid('selectionLimit must be a whole number, 0 or more')
  const quality = options.quality ?? 0.8
  if (!Number.isFinite(quality) || quality < 0 || quality > 1)
    invalid('quality must be between 0 and 1')
  const format = options.format ?? 'original'
  if (!FORMATS.includes(format)) invalid(`Unknown format "${String(format)}"`)
  return {
    mediaKinds: [...new Set(mediaKinds)],
    selectionLimit,
    orderedSelection: options.orderedSelection ?? false,
    maxWidth: nonNegative('maxWidth', options.maxWidth),
    maxHeight: nonNegative('maxHeight', options.maxHeight),
    quality,
    format,
    includeExif: options.includeExif ?? false,
  }
}

export function normalizeCaptureOptions(
  options: CaptureMediaOptions = {}
): NativeCaptureOptions {
  const kind = options.kind ?? 'image'
  if (!MEDIA_KINDS.includes(kind))
    invalid(`Unknown media kind "${String(kind)}"`)
  const camera = options.camera ?? 'back'
  if (!CAMERAS.includes(camera)) invalid(`Unknown camera "${String(camera)}"`)
  const processing = normalizeOptions({
    maxWidth: options.maxWidth,
    maxHeight: options.maxHeight,
    quality: options.quality,
    format: options.format,
    includeExif: options.includeExif,
  })
  return {
    kind,
    camera,
    maxDuration: nonNegative('maxDuration', options.maxDuration),
    maxWidth: processing.maxWidth,
    maxHeight: processing.maxHeight,
    quality: processing.quality,
    format: processing.format,
    includeExif: processing.includeExif,
  }
}
