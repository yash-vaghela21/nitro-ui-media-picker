package com.margelo.nitro.imagepicker

import android.content.Context
import android.content.pm.PackageManager
import com.margelo.nitro.core.ArrayBuffer
import com.margelo.nitro.core.Promise

class HybridImagePicker : HybridImagePickerSpec() {
  private val context: Context
    get() = ImagePickerActivityInitializer.applicationContext
      ?: throw PickerException(PickerErrorCode.E_NO_ACTIVITY, "NitroActivity has not started yet")

  override fun isCameraAvailable(): Boolean {
    val context = ImagePickerActivityInitializer.applicationContext ?: return false
    return context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
  }

  override fun pickMedia(options: NativePickOptions): Promise<NativePickResult> {
    val promise = Promise<NativePickResult>()
    try {
      PickerCoordinator.start(ImagePickerActivityInitializer.currentActivity, PickRequest.from(options), promise)
    } catch (error: Throwable) {
      promise.reject(error)
    }
    return promise
  }

  override fun captureMedia(options: NativeCaptureOptions): Promise<NativePickResult> {
    val promise = Promise<NativePickResult>()
    try {
      val request = PickRequest.from(options)
      if (!isCameraAvailable()) throw PickerException(PickerErrorCode.E_CAMERA_UNAVAILABLE, "This device has no camera")
      PickerCoordinator.start(ImagePickerActivityInitializer.currentActivity, request, promise)
    } catch (error: Throwable) {
      promise.reject(error)
    }
    return promise
  }

  override fun getPendingResult(): Promise<NativePickResult?> = Promise.async {
    PickerCoordinator.awaitOpenPicks()
    PendingResultStore.take(context)
  }

  override fun clearCache(): Promise<Unit> = Promise.parallel {
    PickerCache.clear(context)
  }

  override fun processEncodedImage(data: ArrayBuffer, fileExtension: String, options: NativePickOptions): Promise<NativePickedAsset> {
    // The buffer is only valid during this call, so its bytes are copied before going async.
    val bytes = data.toByteArray()
    return Promise.parallel {
      val request = PickRequest.from(options)
      val file = PickerCache.newFile(context, fileExtension)
      file.writeBytes(bytes)
      try {
        ImageProcessor.process(context, file, request, null)
      } catch (error: Throwable) {
        file.delete()
        throw error
      }
    }
  }

  override fun processFile(path: String, options: NativePickOptions): Promise<NativePickedAsset> = Promise.parallel {
    val request = PickRequest.from(options)
    val source = java.io.File(path)
    // Processing may delete its input, so it works on a copy and never touches the caller's file.
    val copy = PickerCache.newFile(context, source.extension)
    try {
      source.copyTo(copy, overwrite = true)
      ImageProcessor.process(context, copy, request, null)
    } catch (error: Throwable) {
      copy.delete()
      if (error is PickerException) throw error
      throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The file could not be processed: ${error.message}", error)
    }
  }

  companion object : HybridImagePickerSpec.Companion {
    override fun constructor() = HybridImagePicker()
  }
}
