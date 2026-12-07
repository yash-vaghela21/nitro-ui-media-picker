internal import NitroModules
import Foundation
import UIKit

final class HybridImagePicker: HybridImagePickerSpec {
  func isCameraAvailable() throws -> Bool {
    return UIImagePickerController.isSourceTypeAvailable(.camera)
  }

  func pickMedia(options: NativePickOptions) throws -> any Promise<NativePickResult> {
    let promise: any Promise<NativePickResult> = .pending()
    let request: PickRequest
    do {
      request = try PickRequest(options)
    } catch {
      promise.reject(error: error)
      return promise
    }
    Task(priority: .userInitiated) {
      do {
        guard let results = try await PickerPresenter.shared.pickFromLibrary(request) else {
          promise.resolve(result: NativePickResult(canceled: true, assets: []))
          return
        }
        let assets = try await BackgroundTask.run(named: "nitro-ui-media-picker") {
          try await MediaProcessor.process(results, request: request)
        }
        promise.resolve(result: NativePickResult(canceled: false, assets: assets))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func captureMedia(options: NativeCaptureOptions) throws -> any Promise<NativePickResult> {
    let promise: any Promise<NativePickResult> = .pending()
    let request: PickRequest
    do {
      request = try PickRequest(capture: options)
    } catch {
      promise.reject(error: error)
      return promise
    }
    let video = options.kind == .video
    let front = options.camera == .front
    let maxDuration = options.maxDuration
    Task(priority: .userInitiated) {
      do {
        guard let captured = try await CameraPresenter.shared.capture(video: video, front: front, maxDuration: maxDuration) else {
          promise.resolve(result: NativePickResult(canceled: true, assets: []))
          return
        }
        let asset = try await BackgroundTask.run(named: "nitro-ui-media-picker") {
          try await CaptureProcessor.process(captured, request: request)
        }
        promise.resolve(result: NativePickResult(canceled: false, assets: [asset]))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  /// iOS keeps the app alive while the picker is open, so a pick never outlives its request.
  func getPendingResult() throws -> any Promise<NativePickResult?> {
    let promise: any Promise<NativePickResult?> = .pending()
    promise.resolve(result: nil)
    return promise
  }

  func clearCache() throws -> any Promise<Void> {
    let promise: any Promise<Void> = .pending()
    DispatchQueue.global(qos: .utility).async {
      do {
        try PickerCache.clear()
        promise.resolve()
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func processEncodedImage(data: ArrayBuffer, fileExtension: String, options: NativePickOptions) throws -> any Promise<NativePickedAsset> {
    let promise: any Promise<NativePickedAsset> = .pending()
    // The buffer is only valid during this call, so its bytes are copied before going async.
    let bytes = data.withUnsafeBytes { Data($0) }
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        let request = try PickRequest(options)
        let url = try PickerCache.newFileURL(fileExtension: fileExtension)
        try bytes.write(to: url)
        promise.resolve(result: try ImageProcessor.process(fileAt: url, request: request, assetId: nil, suggestedName: nil))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }

  func processFile(path: String, options: NativePickOptions) throws -> any Promise<NativePickedAsset> {
    let promise: any Promise<NativePickedAsset> = .pending()
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        let request = try PickRequest(options)
        let source = URL(fileURLWithPath: path)
        // Processing may delete its input, so it works on a copy and never touches the caller's file.
        let copy = try PickerCache.newFileURL(fileExtension: source.pathExtension)
        try FileManager.default.copyItem(at: source, to: copy)
        promise.resolve(result: try ImageProcessor.process(fileAt: copy, request: request, assetId: nil, suggestedName: nil))
      } catch {
        promise.reject(error: error)
      }
    }
    return promise
  }
}

/// Keeps the app running briefly in the background while picked files are copied and encoded.
enum BackgroundTask {
  static func run<T: Sendable>(named name: String, _ work: @Sendable () async throws -> T) async throws -> T {
    let token = await MainActor.run {
      let token = BackgroundTaskToken()
      // iOS terminates an app whose background task outlives its time, but suspends one that ends it.
      token.identifier = UIApplication.shared.beginBackgroundTask(withName: name) { token.end() }
      return token
    }
    defer {
      Task { @MainActor in token.end() }
    }
    return try await work()
  }
}

@MainActor
private final class BackgroundTaskToken {
  var identifier: UIBackgroundTaskIdentifier = .invalid

  /// Ends the task once, whether its time ran out or the work finished.
  func end() {
    guard identifier != .invalid else { return }
    UIApplication.shared.endBackgroundTask(identifier)
    identifier = .invalid
  }
}
