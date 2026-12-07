import PhotosUI
import UIKit

/// Shows one system photo picker at a time and settles each request exactly once.
@MainActor
final class PickerPresenter: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  static let shared = PickerPresenter()

  /// How long UIKit may take to show the picker before the request fails.
  /// The photos picker runs in a separate system scene and can take seconds to appear on a cold start.
  static let presentationTimeout: TimeInterval = 10

  private var continuation: CheckedContinuation<[PHPickerResult]?, Error>?
  private weak var activePicker: UIViewController?
  private var presentationConfirmed = false

  var isBusy: Bool { continuation != nil }

  /// Resolves with the picked items, or `nil` when the user cancels.
  func pickFromLibrary(_ request: PickRequest) async throws -> [PHPickerResult]? {
    guard continuation == nil, !CameraPresenter.shared.isBusy else {
      throw pickerError(.busy, "Another picker is already open")
    }
    let presenter = try topViewController()
    return try await withCheckedThrowingContinuation { continuation in
      self.continuation = continuation
      let picker = PHPickerViewController(configuration: configuration(for: request))
      picker.delegate = self
      activePicker = picker
      presentationConfirmed = false
      present(picker, from: presenter)
    }
  }

  private func configuration(for request: PickRequest) -> PHPickerConfiguration {
    // Using the shared library gives each result an assetIdentifier, without asking for photo access.
    var configuration = PHPickerConfiguration(photoLibrary: .shared())
    configuration.selectionLimit = request.selectionLimit
    // `.current` hands over the file as stored (HEIC, HEVC) instead of transcoding it first.
    configuration.preferredAssetRepresentationMode = .current
    if request.orderedSelection && request.selectionLimit != 1 {
      configuration.selection = .ordered
    }
    switch (request.includesImages, request.includesVideos) {
    case (true, false): configuration.filter = .images
    case (false, true): configuration.filter = .videos
    default: configuration.filter = .any(of: [.images, .videos])
    }
    return configuration
  }

  private func present(_ picker: UIViewController, from presenter: UIViewController) {
    let show = { [weak self] in
      presenter.present(picker, animated: true) {
        guard let self, self.activePicker === picker else { return }
        self.presentationConfirmed = true
        // Set after presentation: the sheet's controller exists only once UIKit has created it.
        picker.presentationController?.delegate = self
      }
      // UIKit drops a presentation silently when the presenter is busy, and never calls the completion.
      // The picker appears asynchronously, so only a picker still missing after the timeout counts as failed.
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.presentationTimeout) {
        guard let self, self.activePicker === picker, !self.presentationConfirmed, picker.viewIfLoaded?.window == nil else { return }
        let inWindow = presenter.viewIfLoaded?.window != nil
        self.finish(.failure(pickerError(
          .presentationFailed,
          "The picker did not appear within \(Int(Self.presentationTimeout)) s, presented from \(type(of: presenter)) (in window: \(inWindow))"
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

  private func finish(_ result: Result<[PHPickerResult]?, Error>) {
    activePicker = nil
    guard let continuation else { return }
    self.continuation = nil
    continuation.resume(with: result)
  }

  // MARK: - PHPickerViewControllerDelegate

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    // A picker whose request already ended (it failed to appear in time) only closes.
    guard picker === activePicker else { return }
    // Processing starts now, while the sheet animates away.
    finish(.success(results.isEmpty ? nil : results))
  }

  // MARK: - UIAdaptivePresentationControllerDelegate

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    // Swiping the sheet down may not reach the picker delegate on every iOS version.
    guard presentationController.presentedViewController === activePicker else { return }
    finish(.success(nil))
  }
}

/// The view controller at the top of the foreground scene, skipping one that is being dismissed.
@MainActor
func topViewController() throws -> UIViewController {
  let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
  let scene = scenes.first { $0.activationState == .foregroundActive }
    ?? scenes.first { $0.activationState == .foregroundInactive }
    ?? scenes.first
  let windows = scene?.windows ?? []
  let window = windows.first { $0.isKeyWindow } ?? windows.first { !$0.isHidden && $0.windowLevel == .normal }
  guard var top = window?.rootViewController else {
    throw pickerError(.noViewController, "There is no visible window to present the picker from")
  }
  while let presented = top.presentedViewController, !presented.isBeingDismissed {
    top = presented
  }
  return top
}
