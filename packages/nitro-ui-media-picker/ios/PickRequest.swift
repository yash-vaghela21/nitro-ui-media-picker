import Foundation

/// Validated pick options, so native code never trusts unchecked numbers from JavaScript.
struct PickRequest: Sendable {
  let includesImages: Bool
  let includesVideos: Bool
  /// 0 allows any number of items.
  let selectionLimit: Int
  let orderedSelection: Bool
  /// 0 means no limit.
  let maxWidth: Double
  /// 0 means no limit.
  let maxHeight: Double
  let quality: Double
  let format: NativeOutputFormat
  let includeExif: Bool

  init(_ options: NativePickOptions) throws {
    includesImages = options.mediaKinds.contains(.image)
    includesVideos = options.mediaKinds.contains(.video)
    guard includesImages || includesVideos else {
      throw pickerError(.invalidOptions, "mediaKinds must contain 'image', 'video' or both")
    }
    guard options.selectionLimit >= 0, options.selectionLimit.rounded() == options.selectionLimit else {
      throw pickerError(.invalidOptions, "selectionLimit must be a whole number, 0 or more")
    }
    try Self.validate(maxWidth: options.maxWidth, maxHeight: options.maxHeight, quality: options.quality)
    selectionLimit = Int(options.selectionLimit)
    orderedSelection = options.orderedSelection
    maxWidth = options.maxWidth
    maxHeight = options.maxHeight
    quality = options.quality
    format = options.format
    includeExif = options.includeExif
  }

  /// A capture is processed like a single picked item of the captured kind.
  init(capture options: NativeCaptureOptions) throws {
    try Self.validate(maxWidth: options.maxWidth, maxHeight: options.maxHeight, quality: options.quality)
    guard options.maxDuration >= 0, options.maxDuration.isFinite else {
      throw pickerError(.invalidOptions, "maxDuration must be 0 or more")
    }
    includesImages = options.kind == .image
    includesVideos = options.kind == .video
    selectionLimit = 1
    orderedSelection = false
    maxWidth = options.maxWidth
    maxHeight = options.maxHeight
    quality = options.quality
    format = options.format
    includeExif = options.includeExif
  }

  private static func validate(maxWidth: Double, maxHeight: Double, quality: Double) throws {
    guard maxWidth >= 0, maxHeight >= 0, maxWidth.isFinite, maxHeight.isFinite else {
      throw pickerError(.invalidOptions, "maxWidth and maxHeight must be 0 or more")
    }
    guard quality >= 0, quality <= 1 else {
      throw pickerError(.invalidOptions, "quality must be between 0 and 1")
    }
  }
}
