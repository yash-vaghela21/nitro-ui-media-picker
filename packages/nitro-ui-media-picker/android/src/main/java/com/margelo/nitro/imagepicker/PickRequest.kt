package com.margelo.nitro.imagepicker

import android.os.Bundle
import java.util.UUID

/** Saved as a Bundle with the open pick, so a pick restored after Android ended the app keeps its options. */
data class PickRequest(
  val id: String,
  val includesImages: Boolean,
  val includesVideos: Boolean,
  /** 0 allows any number of items. */
  val selectionLimit: Int,
  val orderedSelection: Boolean,
  /** 0 means no limit. */
  val maxWidth: Double,
  /** 0 means no limit. */
  val maxHeight: Double,
  val quality: Double,
  val format: NativeOutputFormat,
  val includeExif: Boolean,
  val capture: Boolean = false,
  val frontCamera: Boolean = false,
  /** Seconds, for video capture. 0 means no limit. */
  val maxDuration: Double = 0.0,
) {
  fun toBundle(): Bundle = Bundle().apply {
    putString(KEY_ID, id)
    putBoolean(KEY_IMAGES, includesImages)
    putBoolean(KEY_VIDEOS, includesVideos)
    putInt(KEY_LIMIT, selectionLimit)
    putBoolean(KEY_ORDERED, orderedSelection)
    putDouble(KEY_MAX_WIDTH, maxWidth)
    putDouble(KEY_MAX_HEIGHT, maxHeight)
    putDouble(KEY_QUALITY, quality)
    putInt(KEY_FORMAT, format.value)
    putBoolean(KEY_EXIF, includeExif)
    putBoolean(KEY_CAPTURE, capture)
    putBoolean(KEY_FRONT, frontCamera)
    putDouble(KEY_MAX_DURATION, maxDuration)
  }

  companion object {
    private const val KEY_ID = "id"
    private const val KEY_IMAGES = "images"
    private const val KEY_VIDEOS = "videos"
    private const val KEY_LIMIT = "selectionLimit"
    private const val KEY_ORDERED = "orderedSelection"
    private const val KEY_MAX_WIDTH = "maxWidth"
    private const val KEY_MAX_HEIGHT = "maxHeight"
    private const val KEY_QUALITY = "quality"
    private const val KEY_FORMAT = "format"
    private const val KEY_EXIF = "includeExif"
    private const val KEY_CAPTURE = "capture"
    private const val KEY_FRONT = "frontCamera"
    private const val KEY_MAX_DURATION = "maxDuration"

    fun from(options: NativePickOptions): PickRequest {
      val images = options.mediaKinds.contains(NativeMediaKind.IMAGE)
      val videos = options.mediaKinds.contains(NativeMediaKind.VIDEO)
      if (!images && !videos) invalid("mediaKinds must contain 'image', 'video' or both")
      val limit = options.selectionLimit
      if (limit < 0 || limit != Math.floor(limit) || limit > Int.MAX_VALUE) invalid("selectionLimit must be a whole number, 0 or more")
      if (options.maxWidth < 0 || options.maxHeight < 0 || options.maxWidth.isInfinite() || options.maxHeight.isInfinite()) {
        invalid("maxWidth and maxHeight must be 0 or more")
      }
      if (options.quality.isNaN() || options.quality < 0 || options.quality > 1) invalid("quality must be between 0 and 1")
      return PickRequest(
        id = UUID.randomUUID().toString(),
        includesImages = images,
        includesVideos = videos,
        selectionLimit = limit.toInt(),
        orderedSelection = options.orderedSelection,
        maxWidth = options.maxWidth,
        maxHeight = options.maxHeight,
        quality = options.quality,
        format = options.format,
        includeExif = options.includeExif,
      )
    }

    fun fromBundle(bundle: Bundle): PickRequest? {
      val id = bundle.getString(KEY_ID) ?: return null
      val format = NativeOutputFormat.entries.firstOrNull { it.value == bundle.getInt(KEY_FORMAT) } ?: NativeOutputFormat.ORIGINAL
      return PickRequest(
        id = id,
        includesImages = bundle.getBoolean(KEY_IMAGES),
        includesVideos = bundle.getBoolean(KEY_VIDEOS),
        selectionLimit = bundle.getInt(KEY_LIMIT),
        orderedSelection = bundle.getBoolean(KEY_ORDERED),
        maxWidth = bundle.getDouble(KEY_MAX_WIDTH),
        maxHeight = bundle.getDouble(KEY_MAX_HEIGHT),
        quality = bundle.getDouble(KEY_QUALITY),
        format = format,
        includeExif = bundle.getBoolean(KEY_EXIF),
        capture = bundle.getBoolean(KEY_CAPTURE),
        frontCamera = bundle.getBoolean(KEY_FRONT),
        maxDuration = bundle.getDouble(KEY_MAX_DURATION),
      )
    }

    /** A capture is processed like a single picked item of the captured kind. */
    fun from(options: NativeCaptureOptions): PickRequest {
      if (options.maxDuration < 0 || options.maxDuration.isInfinite() || options.maxDuration.isNaN()) invalid("maxDuration must be 0 or more")
      val processing = from(
        NativePickOptions(
          mediaKinds = arrayOf(options.kind),
          selectionLimit = 1.0,
          orderedSelection = false,
          maxWidth = options.maxWidth,
          maxHeight = options.maxHeight,
          quality = options.quality,
          format = options.format,
          includeExif = options.includeExif,
        ),
      )
      return processing.copy(
        capture = true,
        frontCamera = options.camera == NativeCameraDevice.FRONT,
        maxDuration = options.maxDuration,
      )
    }

    private fun invalid(message: String): Nothing = throw PickerException(PickerErrorCode.E_INVALID_OPTIONS, message)
  }
}
