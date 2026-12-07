internal import NitroModules

/// Error codes shared with the TypeScript wrapper, which parses the `CODE:` prefix of the message.
enum PickerErrorCode: String {
  case busy = "E_BUSY"
  case invalidOptions = "E_INVALID_OPTIONS"
  case noViewController = "E_NO_VIEW_CONTROLLER"
  case presentationFailed = "E_PRESENTATION_FAILED"
  case unsupportedMedia = "E_UNSUPPORTED_MEDIA"
  case processingFailed = "E_PROCESSING_FAILED"
  case cameraUnavailable = "E_CAMERA_UNAVAILABLE"
  case permissionDenied = "E_PERMISSION_DENIED"
  case setupRequired = "E_SETUP_REQUIRED"
}

func pickerError(_ code: PickerErrorCode, _ message: String) -> RuntimeError {
  return RuntimeError("\(code.rawValue): \(message)")
}
