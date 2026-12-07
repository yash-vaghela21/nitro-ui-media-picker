import AVFoundation
import UIKit
import UniformTypeIdentifiers

/// What the camera returned. UIKit's info dictionary is not Sendable, but it is only read once, off the main thread.
struct CapturedMedia: @unchecked Sendable {
  let info: [UIImagePickerController.InfoKey: Any]
}

@MainActor
final class CameraPresenter: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
  static let shared = CameraPresenter()

  private var busy = false
  private var continuation: CheckedContinuation<CapturedMedia?, Error>?
  private weak var activeCamera: UIImagePickerController?
  private var presentationConfirmed = false

  var isBusy: Bool { busy }

  /// Resolves with the captured photo or video, or `nil` when the user cancels.
  func capture(video: Bool, front: Bool, maxDuration: Double) async throws -> CapturedMedia? {
    guard !busy, !PickerPresenter.shared.isBusy else {
      throw pickerError(.busy, "Another picker is already open")
    }
    // Reserved before the permission prompt, which suspends, so a second call cannot slip in meanwhile.
    busy = true
    do {
      guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
        throw pickerError(.cameraUnavailable, "This device has no camera")
      }
      // iOS ends the app when it uses the camera or microphone without these keys.
      try requireUsageDescription("NSCameraUsageDescription")
      if video { try requireUsageDescription("NSMicrophoneUsageDescription") }
      try await requireCameraAccess()
      let presenter = try topViewController()
      return try await withCheckedThrowingContinuation { continuation in
        self.continuation = continuation
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.mediaTypes = [video ? UTType.movie.identifier : UTType.image.identifier]
        if video {
          camera.cameraCaptureMode = .video
          camera.videoQuality = .typeHigh
          if maxDuration > 0 { camera.videoMaximumDuration = maxDuration }
        }
        let device: UIImagePickerController.CameraDevice = front ? .front : .rear
        if UIImagePickerController.isCameraDeviceAvailable(device) { camera.cameraDevice = device }
        camera.delegate = self
        activeCamera = camera
        present(camera, from: presenter)
      }
    } catch {
      busy = false
      throw error
    }
  }

  private func present(_ camera: UIImagePickerController, from presenter: UIViewController) {
    presentationConfirmed = false
    let show = { [weak self] in
      presenter.present(camera, animated: true) {
        guard let self, self.activeCamera === camera else { return }
        self.presentationConfirmed = true
      }
      // UIKit drops a presentation silently when the presenter is busy and never calls the completion,
      // which would leave the camera reserved for good.
      DispatchQueue.main.asyncAfter(deadline: .now() + PickerPresenter.presentationTimeout) {
        guard let self, self.activeCamera === camera, !self.presentationConfirmed, camera.viewIfLoaded?.window == nil else { return }
        self.finish(.failure(pickerError(
          .presentationFailed,
          "The camera did not appear within \(Int(PickerPresenter.presentationTimeout)) s, presented from \(type(of: presenter))"
        )))
      }
    }
    // Presenting during another transition (a push, a sheet closing) is ignored by UIKit, so wait for it.
    if let coordinator = presenter.transitionCoordinator {
      coordinator.animate(alongsideTransition: nil) { _ in show() }
    } else {
      show()
    }
  }

  private func requireUsageDescription(_ key: String) throws {
    if Bundle.main.object(forInfoDictionaryKey: key) == nil {
      throw pickerError(.setupRequired, "\(key) is missing from Info.plist. Run `bunx nitro-ui-media-picker setup` and rebuild.")
    }
  }

  private func requireCameraAccess() async throws {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      return
    case .notDetermined:
      if await AVCaptureDevice.requestAccess(for: .video) { return }
    default:
      break
    }
    throw pickerError(.permissionDenied, "Camera access was denied. The user can allow it in Settings.")
  }

  private func finish(_ result: Result<CapturedMedia?, Error>) {
    activeCamera = nil
    busy = false
    guard let continuation else { return }
    self.continuation = nil
    continuation.resume(with: result)
  }

  // MARK: - UIImagePickerControllerDelegate

  func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
    picker.dismiss(animated: true)
    guard picker === activeCamera else { return }
    finish(.success(CapturedMedia(info: info)))
  }

  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
    picker.dismiss(animated: true)
    guard picker === activeCamera else { return }
    finish(.success(nil))
  }
}

enum CaptureProcessor {
  static func process(_ captured: CapturedMedia, request: PickRequest) async throws -> NativePickedAsset {
    if let movie = captured.info[.mediaURL] as? URL {
      // The camera's file lives in a temporary folder that iOS may empty, so it is moved into the cache.
      let target = try PickerCache.newFileURL(fileExtension: movie.pathExtension.isEmpty ? "mov" : movie.pathExtension)
      try FileManager.default.moveItem(at: movie, to: target)
      return try await VideoProcessor.describe(fileAt: target, assetId: nil, suggestedName: nil)
    }
    guard let image = captured.info[.originalImage] as? UIImage, let cgImage = image.cgImage else {
      throw pickerError(.processingFailed, "The camera returned no image")
    }
    let metadata = captured.info[.mediaMetadata] as? [CFString: Any] ?? [:]
    let url = try writeJPEG(cgImage, orientation: CGImagePropertyOrientation(image.imageOrientation), metadata: metadata, request: request)
    return try ImageProcessor.process(fileAt: url, request: request, assetId: nil, suggestedName: nil)
  }

  private static func writeJPEG(_ image: CGImage, orientation: CGImagePropertyOrientation, metadata: [CFString: Any], request: PickRequest) throws -> URL {
    let url = try PickerCache.newFileURL(fileExtension: "jpg")
    guard let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
      throw pickerError(.processingFailed, "The photo could not be written")
    }
    // Written once at full quality when it is re-encoded afterwards, so it is not compressed twice.
    let reencoded = request.format != .original || request.maxWidth > 0 || request.maxHeight > 0
    var properties = metadata
    properties[kCGImagePropertyOrientation] = orientation.rawValue
    properties[kCGImageDestinationLossyCompressionQuality] = reencoded ? 1.0 : request.quality
    CGImageDestinationAddImage(destination, image, properties as CFDictionary)
    guard CGImageDestinationFinalize(destination) else {
      throw pickerError(.processingFailed, "The photo could not be written")
    }
    return url
  }
}

extension CGImagePropertyOrientation {
  init(_ orientation: UIImage.Orientation) {
    switch orientation {
    case .up: self = .up
    case .upMirrored: self = .upMirrored
    case .down: self = .down
    case .downMirrored: self = .downMirrored
    case .left: self = .left
    case .leftMirrored: self = .leftMirrored
    case .right: self = .right
    case .rightMirrored: self = .rightMirrored
    @unknown default: self = .up
    }
  }
}
