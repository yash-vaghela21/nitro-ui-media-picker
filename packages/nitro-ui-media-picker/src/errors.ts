export type ImagePickerErrorCode =
  | 'E_BUSY'
  | 'E_INVALID_OPTIONS'
  | 'E_NO_VIEW_CONTROLLER'
  | 'E_NO_ACTIVITY'
  | 'E_SETUP_REQUIRED'
  | 'E_PRESENTATION_FAILED'
  | 'E_UNSUPPORTED_MEDIA'
  | 'E_CAMERA_UNAVAILABLE'
  | 'E_PERMISSION_DENIED'
  | 'E_PROCESSING_FAILED'
  | 'E_NOT_IMPLEMENTED'
  | 'E_UNKNOWN'

const KNOWN_CODES = new Set<string>([
  'E_BUSY',
  'E_INVALID_OPTIONS',
  'E_NO_VIEW_CONTROLLER',
  'E_NO_ACTIVITY',
  'E_SETUP_REQUIRED',
  'E_PRESENTATION_FAILED',
  'E_UNSUPPORTED_MEDIA',
  'E_CAMERA_UNAVAILABLE',
  'E_PERMISSION_DENIED',
  'E_PROCESSING_FAILED',
  'E_NOT_IMPLEMENTED',
])

export class ImagePickerError extends Error {
  readonly code: ImagePickerErrorCode

  constructor(
    code: ImagePickerErrorCode,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(message, options)
    this.name = 'ImagePickerError'
    this.code = code
  }
}

/** Native errors carry their code as a `E_CODE: message` prefix. */
export function toImagePickerError(error: unknown): ImagePickerError {
  if (error instanceof ImagePickerError) return error
  const message = error instanceof Error ? error.message : String(error)
  const match = /(E_[A-Z_]+):\s*(.*)$/s.exec(message)
  if (match !== null && KNOWN_CODES.has(match[1]!)) {
    return new ImagePickerError(match[1] as ImagePickerErrorCode, match[2]!, {
      cause: error,
    })
  }
  return new ImagePickerError('E_UNKNOWN', message, { cause: error })
}
