import AVFoundation
import Foundation
import PhotosUI
import UniformTypeIdentifiers

/// Copies picked items out of the photos service and turns them into assets, in selection order.
enum MediaProcessor {
  /// Enough to overlap iCloud downloads and decoding without spiking memory on large selections.
  static let maxConcurrentItems = 3

  static func process(_ results: [PHPickerResult], request: PickRequest) async throws -> [NativePickedAsset] {
    var assets = [NativePickedAsset?](repeating: nil, count: results.count)
    do {
      try await withThrowingTaskGroup(of: (Int, NativePickedAsset).self) { group in
        var next = 0
        func startNext() {
          guard next < results.count else { return }
          let index = next
          let result = results[index]
          next += 1
          group.addTask { (index, try await process(result, request: request)) }
        }
        for _ in 0..<min(maxConcurrentItems, results.count) { startNext() }
        while let (index, asset) = try await group.next() {
          assets[index] = asset
          startNext()
        }
      }
    } catch {
      // A failed pick leaves nothing behind in the cache folder.
      for asset in assets.compactMap({ $0 }) { try? FileManager.default.removeItem(atPath: asset.path) }
      throw error
    }
    return assets.compactMap { $0 }
  }

  private static func process(_ result: PHPickerResult, request: PickRequest) async throws -> NativePickedAsset {
    let provider = result.itemProvider
    let name = provider.suggestedName
    if request.includesVideos, let type = registeredType(of: provider, conformingTo: .movie) {
      let url = try await copyFile(from: provider, typeIdentifier: type)
      return try await VideoProcessor.describe(fileAt: url, assetId: result.assetIdentifier, suggestedName: name)
    }
    if request.includesImages, let type = registeredType(of: provider, conformingTo: .image) {
      let url = try await copyFile(from: provider, typeIdentifier: type)
      do {
        return try ImageProcessor.process(fileAt: url, request: request, assetId: result.assetIdentifier, suggestedName: name)
      } catch {
        try? FileManager.default.removeItem(at: url)
        throw error
      }
    }
    throw pickerError(.unsupportedMedia, "The picked item has no supported type: \(provider.registeredTypeIdentifiers.joined(separator: ", "))")
  }

  /// The most specific registered type (such as `public.heic`), so the file is not converted on the way out.
  private static func registeredType(of provider: NSItemProvider, conformingTo base: UTType) -> String? {
    if let specific = provider.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: base) == true }) {
      return specific
    }
    // Some AirDrop and synced files register no identifiers, but still load as the base type.
    return provider.hasItemConformingToTypeIdentifier(base.identifier) ? base.identifier : nil
  }

  /// The photos service deletes its temporary file when the callback returns, so it is moved out inside it.
  private static func copyFile(from provider: NSItemProvider, typeIdentifier: String) async throws -> URL {
    let box = ProgressBox()
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        box.progress = provider.loadFileRepresentation(forTypeIdentifier: typeIdentifier) { url, error in
          guard let url else {
            let reason = error?.localizedDescription ?? "no file was returned"
            continuation.resume(throwing: pickerError(.processingFailed, "The picked item could not be loaded: \(reason)"))
            return
          }
          do {
            let ext = url.pathExtension.isEmpty ? (UTType(typeIdentifier)?.preferredFilenameExtension ?? "") : url.pathExtension
            let destination = try PickerCache.newFileURL(fileExtension: ext)
            do {
              try FileManager.default.moveItem(at: url, to: destination)
            } catch {
              // Moving fails across volumes; copying always works.
              try FileManager.default.copyItem(at: url, to: destination)
            }
            continuation.resume(returning: destination)
          } catch {
            continuation.resume(throwing: pickerError(.processingFailed, "The picked item could not be saved: \(error.localizedDescription)"))
          }
        }
      }
    } onCancel: {
      box.progress?.cancel()
    }
  }
}

/// Holds the load's Progress so a cancelled task can stop an iCloud download.
private final class ProgressBox: @unchecked Sendable {
  var progress: Progress?
}

enum VideoProcessor {
  static func describe(fileAt url: URL, assetId: String?, suggestedName: String?) async throws -> NativePickedAsset {
    let asset = AVURLAsset(url: url)
    var width = 0.0
    var height = 0.0
    var duration = 0.0
    do {
      duration = try await asset.load(.duration).seconds
      if let track = try await asset.loadTracks(withMediaType: .video).first {
        let (size, transform) = try await track.load(.naturalSize, .preferredTransform)
        // A portrait recording is stored landscape with a rotation transform.
        let displayed = size.applying(transform)
        width = abs(displayed.width)
        height = abs(displayed.height)
      }
    } catch {
      try? FileManager.default.removeItem(at: url)
      throw pickerError(.processingFailed, "The picked video could not be read: \(error.localizedDescription)")
    }
    return NativePickedAsset(
      path: url.path,
      uri: url.absoluteString,
      kind: .video,
      mimeType: PickerCache.mimeType(of: url),
      width: width,
      height: height,
      fileSize: PickerCache.fileSize(of: url),
      fileName: PickerCache.displayName(suggested: suggestedName, for: url),
      duration: duration.isFinite ? duration : 0,
      assetId: assetId,
      exifJson: nil
    )
  }
}
