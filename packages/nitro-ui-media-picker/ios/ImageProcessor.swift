import Foundation
import ImageIO
import UniformTypeIdentifiers

enum ImageProcessor {
  static func process(fileAt url: URL, request: PickRequest, assetId: String?, suggestedName: String?) throws -> NativePickedAsset {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
          CGImageSourceGetCount(source) > 0 else {
      throw pickerError(.processingFailed, "The picked file is not a readable image")
    }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
    let pixelWidth = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue ?? 0
    let pixelHeight = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue ?? 0
    let orientation = (properties[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
    // Orientations 5...8 rotate by 90 degrees, so the displayed width is the stored height.
    let rotated = orientation >= 5 && orientation <= 8
    let displayWidth = rotated ? pixelHeight : pixelWidth
    let displayHeight = rotated ? pixelWidth : pixelHeight
    guard displayWidth > 0, displayHeight > 0 else {
      throw pickerError(.processingFailed, "The picked image has no size")
    }

    let scale = min(
      1,
      request.maxWidth > 0 ? request.maxWidth / displayWidth : 1,
      request.maxHeight > 0 ? request.maxHeight / displayHeight : 1
    )
    let exifJson = request.includeExif ? MetadataJSON.encode(properties) : nil

    if scale >= 1 && request.format == .original {
      return asset(at: url, width: displayWidth, height: displayHeight, assetId: assetId, suggestedName: suggestedName, exifJson: exifJson)
    }

    let outputType = encodableType(for: request.format, sourceType: CGImageSourceGetType(source) as String?)
    let maxPixelSize = max(1, (max(displayWidth, displayHeight) * scale).rounded())
    let thumbnailOptions: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      // Applies the EXIF orientation to the pixels, so the output needs no orientation tag.
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    // Decodes straight to the target size instead of decoding the full image and scaling it.
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions as CFDictionary) else {
      throw pickerError(.processingFailed, "The picked image could not be decoded")
    }

    let outputURL = try PickerCache.newFileURL(fileExtension: outputType.preferredFilenameExtension ?? "jpg")
    guard let destination = CGImageDestinationCreateWithURL(outputURL as CFURL, outputType.identifier as CFString, 1, nil) else {
      throw pickerError(.processingFailed, "Cannot write \(outputType.identifier) images on this device")
    }
    var destinationProperties: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: request.quality]
    if request.includeExif {
      // Keep the metadata, minus the orientation the pixels now already carry.
      for key in [kCGImagePropertyExifDictionary, kCGImagePropertyGPSDictionary, kCGImagePropertyTIFFDictionary] {
        if let value = properties[key] { destinationProperties[key] = value }
      }
      destinationProperties[kCGImagePropertyOrientation] = 1
    }
    CGImageDestinationAddImage(destination, image, destinationProperties as CFDictionary)
    guard CGImageDestinationFinalize(destination) else {
      try? FileManager.default.removeItem(at: outputURL)
      throw pickerError(.processingFailed, "The image could not be encoded")
    }
    try? FileManager.default.removeItem(at: url)
    return asset(
      at: outputURL,
      width: Double(image.width),
      height: Double(image.height),
      assetId: assetId,
      suggestedName: suggestedName,
      exifJson: exifJson
    )
  }

  private static func asset(at url: URL, width: Double, height: Double, assetId: String?, suggestedName: String?, exifJson: String?) -> NativePickedAsset {
    return NativePickedAsset(
      path: url.path,
      uri: url.absoluteString,
      kind: .image,
      mimeType: PickerCache.mimeType(of: url),
      width: width,
      height: height,
      fileSize: PickerCache.fileSize(of: url),
      fileName: PickerCache.displayName(suggested: suggestedName, for: url),
      duration: 0,
      assetId: assetId,
      exifJson: exifJson
    )
  }

  /// The type to encode to. HEIC falls back to JPEG where the device has no HEIC encoder.
  static func encodableType(for format: NativeOutputFormat, sourceType: String?) -> UTType {
    let writable = Set((CGImageDestinationCopyTypeIdentifiers() as? [String]) ?? [])
    switch format {
    case .jpeg: return .jpeg
    case .png: return .png
    case .heic: return writable.contains(UTType.heic.identifier) ? .heic : .jpeg
    case .original:
      // Keep the source format when it is one we can write, so a resized PNG keeps its transparency.
      if let sourceType, let type = UTType(sourceType), [UTType.jpeg, .png, .heic].contains(type), writable.contains(type.identifier) {
        return type
      }
      return .jpeg
    }
  }
}

/// Converts ImageIO properties to a JSON object string, dropping values JSON cannot hold.
enum MetadataJSON {
  static func encode(_ properties: [CFString: Any]) -> String? {
    var object: [String: Any] = [:]
    for (key, value) in properties {
      if let converted = convert(value) { object[key as String] = converted }
    }
    guard JSONSerialization.isValidJSONObject(object),
          let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else {
      return nil
    }
    return String(data: data, encoding: .utf8)
  }

  private static func convert(_ value: Any) -> Any? {
    switch value {
    case let string as String: return string
    case let number as NSNumber:
      let double = number.doubleValue
      return double.isFinite ? number : nil
    case let array as [Any]: return array.compactMap(convert)
    case let dictionary as [AnyHashable: Any]:
      var object: [String: Any] = [:]
      for (key, nested) in dictionary {
        if let converted = convert(nested) { object[String(describing: key)] = converted }
      }
      return object
    default: return nil
    }
  }
}
