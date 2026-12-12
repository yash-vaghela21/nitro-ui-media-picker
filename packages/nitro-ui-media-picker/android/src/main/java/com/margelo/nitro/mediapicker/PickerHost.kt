package com.margelo.nitro.mediapicker

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.ext.SdkExtensions
import android.provider.MediaStore
import android.view.ViewTreeObserver
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import com.margelo.nitroui.runtime.NitroActivity
import java.io.File
import java.lang.ref.WeakReference

/**
 * Opens the photo picker or the camera straight from the app's NitroActivity, the way a plain Android app
 * does, so nothing else has to start or draw before the picker appears.
 *
 * NitroActivity drops its saved state when Android recreates it, and with it the activity result registry's
 * record of the open picker. This object saves that record next to NitroActivity's state and restores it into
 * the new activity before Android delivers the result, so a pick survives a rotation, "Don't keep
 * activities", and Android ending the app while the picker is open. Main thread only.
 */
internal object PickerHost : Application.ActivityLifecycleCallbacks {
  private const val STATE = "com.margelo.nitro.mediapicker.PICK"
  private const val STATE_REGISTRY = "registry"
  private const val STATE_REQUEST = "request"
  private const val STATE_LAUNCHED = "launched"
  private const val STATE_HANDED_OVER = "handedOver"
  private const val STATE_PICKER_SHOWN = "pickerShown"
  private const val STATE_URIS = "uris"
  private const val STATE_CAPTURE_FILE = "captureFile"
  private const val KEY_PICKER = "com.margelo.nitro.mediapicker.picker"
  private const val KEY_CAMERA = "com.margelo.nitro.mediapicker.camera"
  private const val KEY_PERMISSION = "com.margelo.nitro.mediapicker.permission"

  private class Pick(val request: PickRequest) {
    var launched = false
    var handedOver = false
    /** Whether the picker has taken focus from the activity since it was launched. */
    var pickerShown = false
    var pickedUris: ArrayList<Uri> = arrayListOf()
    var captureFile: File? = null
  }

  private var installed = false
  private var pick: Pick? = null
  private var host: WeakReference<ComponentActivity>? = null
  private var focusListener: ViewTreeObserver.OnWindowFocusChangeListener? = null
  private var launchers: List<ActivityResultLauncher<*>> = emptyList()
  private var launch: () -> Unit = {}

  fun install(application: Application) {
    if (installed) return
    installed = true
    application.registerActivityLifecycleCallbacks(this)
  }

  fun start(activity: ComponentActivity, request: PickRequest) {
    // A new JavaScript runtime can start a pick while its predecessor's pick is still unresolved. That pick
    // loses its callbacks here, so it is cancelled now instead of being waited on forever.
    pick?.let { previous ->
      if (!previous.handedOver) {
        previous.handedOver = true
        PickerCoordinator.canceled(previous.request.id)
      }
    }
    val current = Pick(request)
    pick = current
    PickerCoordinator.opened(request.id)
    attach(activity, current)
    launch()
  }

  private fun attach(activity: ComponentActivity, current: Pick) {
    detach()
    host = WeakReference(activity)
    val registry = activity.activityResultRegistry
    launch = if (current.request.capture) {
      val camera = registry.register(KEY_CAMERA, CaptureContract(current.request.includesVideos, current.request.frontCamera, current.request.maxDuration)) { saved ->
        onCaptured(saved)
      }
      val launchCamera = { launchCamera(activity, current, camera) }
      val permission = registry.register(KEY_PERMISSION, RequestPermission()) { granted ->
        if (granted) launchCamera() else fail(PickerErrorCode.E_PERMISSION_DENIED, "Camera access was denied. The user can allow it in Settings.")
      }
      launchers = listOf(camera, permission)
      ({
        if (needsCameraPermission(activity)) permission.launch(Manifest.permission.CAMERA) else launchCamera()
      })
    } else {
      val (launcher, input) = registerPicker(activity, current.request)
      launchers = listOf(launcher)
      ({
        current.launched = true
        try {
          launcher.launch(input)
        } catch (error: ActivityNotFoundException) {
          fail(PickerErrorCode.E_SETUP_REQUIRED, "No photo picker is available on this device", error)
        }
      })
    }
    val listener = ViewTreeObserver.OnWindowFocusChangeListener { hasFocus -> onFocusChanged(current, hasFocus) }
    activity.window.decorView.viewTreeObserver.addOnWindowFocusChangeListener(listener)
    focusListener = listener
  }

  private fun detach() {
    val activity = host?.get()
    focusListener?.let { listener -> activity?.window?.decorView?.viewTreeObserver?.removeOnWindowFocusChangeListener(listener) }
    focusListener = null
    launchers.forEach { it.unregister() }
    launchers = emptyList()
    launch = {}
    host = null
  }

  private fun registerPicker(activity: ComponentActivity, request: PickRequest): Pair<ActivityResultLauncher<PickVisualMediaRequest>, PickVisualMediaRequest> {
    val mediaType: PickVisualMedia.VisualMediaType = when {
      request.includesImages && request.includesVideos -> PickVisualMedia.ImageAndVideo
      request.includesVideos -> PickVisualMedia.VideoOnly
      else -> PickVisualMedia.ImageOnly
    }
    val input = PickVisualMediaRequest.Builder()
      .setMediaType(mediaType)
      .setOrderedSelection(request.orderedSelection)
      .build()
    val registry = activity.activityResultRegistry
    val limit = effectiveLimit(request.selectionLimit)
    if (limit == 1) {
      return registry.register(KEY_PICKER, PickVisualMedia()) { uri: Uri? -> onPicked(listOfNotNull(uri)) } to input
    }
    // With no limit, AndroidX picks the most the installed picker accepts.
    val contract = if (request.selectionLimit == 0) PickMultipleVisualMedia() else PickMultipleVisualMedia(limit)
    return registry.register(KEY_PICKER, contract) { uris: List<Uri> -> onPicked(uris) } to input
  }

  private fun launchCamera(activity: ComponentActivity, current: Pick, camera: ActivityResultLauncher<Uri>) {
    current.launched = true
    // The permission dialog also takes focus; only the camera app counts for the focus check.
    current.pickerShown = false
    val file = current.captureFile
      ?: PickerCache.newFile(activity.applicationContext, if (current.request.includesVideos) "mp4" else "jpg").also { current.captureFile = it }
    try {
      camera.launch(CaptureFileProvider.uriFor(activity.applicationContext, file))
    } catch (error: ActivityNotFoundException) {
      file.delete()
      fail(PickerErrorCode.E_CAMERA_UNAVAILABLE, "No camera app is installed", error)
    } catch (error: SecurityException) {
      file.delete()
      fail(PickerErrorCode.E_SETUP_REQUIRED, "The camera could not write the capture. Run `bunx nitro-ui-media-picker setup` and rebuild.", error)
    }
  }

  private fun onPicked(uris: List<Uri>) {
    val current = pick ?: return
    if (current.handedOver) return
    current.handedOver = true
    if (uris.isEmpty()) {
      PickerCoordinator.canceled(current.request.id)
      finish(current)
      return
    }
    current.pickedUris = ArrayList(uris)
    process(current)
  }

  private fun onCaptured(saved: Boolean) {
    val current = pick ?: return
    if (current.handedOver) return
    current.handedOver = true
    val file = current.captureFile
    // Some camera apps report success without writing anything.
    if (!saved || file == null || !file.exists() || file.length() == 0L) {
      file?.delete()
      PickerCoordinator.canceled(current.request.id)
      finish(current)
      return
    }
    process(current)
  }

  /** The pick stays recorded until its files are processed, so Android ending the app meanwhile does not lose it. */
  private fun process(current: Pick) {
    val context = ImagePickerActivityInitializer.applicationContext ?: return
    val file = current.captureFile
    if (current.request.capture && file != null) {
      PickerCoordinator.captured(context, current.request, file) { finish(current) }
    } else {
      PickerCoordinator.picked(context, current.request, current.pickedUris) { finish(current) }
    }
  }

  private fun fail(code: PickerErrorCode, message: String, cause: Throwable? = null) {
    val current = pick ?: return
    current.handedOver = true
    PickerCoordinator.failed(current.request.id, PickerException(code, message, cause))
    finish(current)
  }

  private fun finish(current: Pick) {
    if (pick !== current) return
    detach()
    pick = null
  }

  private fun onFocusChanged(current: Pick, hasFocus: Boolean) {
    if (pick !== current || !current.launched || current.handedOver) return
    if (!hasFocus) {
      current.pickerShown = true
      return
    }
    // Focus comes back only once the picker has closed, and Android delivers its result before that.
    // Focus with nothing delivered means the result was lost, so the pick is cancelled instead of left open.
    if (current.pickerShown) {
      current.handedOver = true
      PickerCoordinator.canceled(current.request.id)
      finish(current)
    }
  }

  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {
    val current = pick ?: return
    if (activity !is ComponentActivity || host?.get() !== activity) return
    val registry = Bundle().also { activity.activityResultRegistry.onSaveInstanceState(it) }
    outState.putBundle(STATE, Bundle().apply {
      putBundle(STATE_REGISTRY, registry)
      putBundle(STATE_REQUEST, current.request.toBundle())
      putBoolean(STATE_LAUNCHED, current.launched)
      putBoolean(STATE_HANDED_OVER, current.handedOver)
      putBoolean(STATE_PICKER_SHOWN, current.pickerShown)
      putParcelableArrayList(STATE_URIS, current.pickedUris)
      current.captureFile?.let { putString(STATE_CAPTURE_FILE, it.path) }
    })
  }

  // Runs after NitroActivity.onCreate, which installed these callbacks on the app's first launch, and before
  // Android delivers activity results to the new activity.
  override fun onActivityPostCreated(activity: Activity, savedInstanceState: Bundle?) {
    if (activity !is NitroActivity) return
    val saved = savedInstanceState?.getBundle(STATE)
    val current = pick ?: saved?.let(::restore)
    if (current == null) {
      return
    }
    if (saved == null) {
      // A new activity without this pick's state: the result goes to the old one, which is gone.
      if (!current.handedOver) {
        current.handedOver = true
        PickerCoordinator.canceled(current.request.id)
        finish(current)
      }
      return
    }
    saved.getBundle(STATE_REGISTRY)?.let { activity.activityResultRegistry.onRestoreInstanceState(it) }
    attach(activity, current)
    if (current.handedOver && !PickerCoordinator.isInFlight(current.request.id)) {
      // Android ended the app while the files were being copied: start again from the saved selection.
      process(current)
    }
  }

  private fun restore(saved: Bundle): Pick? {
    @Suppress("DEPRECATION")
    val request = saved.getBundle(STATE_REQUEST)?.let(PickRequest::fromBundle) ?: return null
    if (PickerCoordinator.isSettled(request.id)) return null
    val restored = Pick(request).apply {
      launched = saved.getBoolean(STATE_LAUNCHED)
      handedOver = saved.getBoolean(STATE_HANDED_OVER)
      pickerShown = saved.getBoolean(STATE_PICKER_SHOWN)
      @Suppress("DEPRECATION")
      pickedUris = saved.getParcelableArrayList(STATE_URIS) ?: arrayListOf()
      captureFile = saved.getString(STATE_CAPTURE_FILE)?.let(::File)
    }
    pick = restored
    PickerCoordinator.opened(request.id)
    return restored
  }

  override fun onActivityDestroyed(activity: Activity) {
    if (host?.get() !== activity) return
    val current = pick
    // Leaving for good, not being recreated: the picker's result can no longer arrive.
    if (current != null && activity.isFinishing && !current.handedOver) {
      current.handedOver = true
      PickerCoordinator.canceled(current.request.id)
      finish(current)
      return
    }
    // Recreated: the new activity's registry takes over, restored from the saved state.
    focusListener = null
    launchers = emptyList()
    launch = {}
    host = null
  }

  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
  override fun onActivityStarted(activity: Activity) = Unit
  override fun onActivityResumed(activity: Activity) = Unit
  override fun onActivityPaused(activity: Activity) = Unit
  override fun onActivityStopped(activity: Activity) = Unit

  /**
   * A camera app may only be started without the CAMERA permission when the app does not declare it.
   * An app that declares it (for its own camera screen, for example) must hold it first.
   */
  fun needsCameraPermission(context: Context): Boolean {
    if (context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) return false
    val declared = runCatching {
      @Suppress("DEPRECATION")
      context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions
    }.getOrNull()
    return declared?.contains(Manifest.permission.CAMERA) == true
  }

  /**
   * The system picker rejects a limit above `MediaStore.getPickImagesMaxLimit()`, and a multiple-item
   * picker needs at least 2. 0 means as many as the picker allows.
   */
  fun effectiveLimit(requested: Int): Int {
    val platformMax = if (hasSystemPicker()) MediaStore.getPickImagesMaxLimit() else Int.MAX_VALUE
    val limit = if (requested == 0) platformMax else minOf(requested, platformMax)
    return if (limit <= 1) 1 else limit
  }

  private fun hasSystemPicker(): Boolean = when {
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> true
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2
    else -> false
  }
}
