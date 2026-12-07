import Foundation
import UniformTypeIdentifiers

/// Every file the package writes lives in one cache folder, so `clearCache()` can remove them all.
enum PickerCache {
  static var directory: URL {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    return caches.appendingPathComponent("nitro-ui-media-picker", isDirectory: true)
  }

  static func newFileURL(fileExtension: String) throws -> URL {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let name = UUID().uuidString
    let ext = fileExtension.lowercased()
    return ext.isEmpty ? directory.appendingPathComponent(name) : directory.appendingPathComponent(name).appendingPathExtension(ext)
  }

  static func clear() throws {
    if FileManager.default.fileExists(atPath: directory.path) {
      try FileManager.default.removeItem(at: directory)
    }
  }

  static func fileSize(of url: URL) -> Double {
    let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
    return (attributes?[.size] as? NSNumber)?.doubleValue ?? 0
  }

  static func mimeType(of url: URL) -> String {
    return UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
  }

  /// A readable name such as `IMG_0042.heic`, falling back to the written file's name.
  static func displayName(suggested: String?, for url: URL) -> String {
    guard let suggested, !suggested.isEmpty else { return url.lastPathComponent }
    let ext = url.pathExtension
    return ext.isEmpty ? suggested : "\(suggested).\(ext)"
  }
}
