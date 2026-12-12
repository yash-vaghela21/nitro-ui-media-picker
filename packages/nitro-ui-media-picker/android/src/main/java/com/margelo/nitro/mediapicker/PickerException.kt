package com.margelo.nitro.mediapicker

/** Error codes shared with the TypeScript wrapper, which parses the `CODE:` prefix of the message. */
enum class PickerErrorCode {
  E_BUSY,
  E_INVALID_OPTIONS,
  E_NO_ACTIVITY,
  E_SETUP_REQUIRED,
  E_UNSUPPORTED_MEDIA,
  E_PROCESSING_FAILED,
  E_CAMERA_UNAVAILABLE,
  E_PERMISSION_DENIED,
}

class PickerException(code: PickerErrorCode, message: String, cause: Throwable? = null) :
  Exception("${code.name}: $message", cause)
