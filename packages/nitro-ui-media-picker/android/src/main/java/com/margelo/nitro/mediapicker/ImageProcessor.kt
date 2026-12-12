package com.margelo.nitro.mediapicker

import android.content.ContentResolver
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.exifinterface.media.ExifInterface
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Caps the bitmap memory of images being re-encoded at the same time. A 12 MP photo takes 48 MB decoded,
 * so three full-size photos at once can exhaust a low-end device; resized ones are small and still run together.
 */
internal object DecodeBudget {
  private const val LIMIT_BYTES = 96L * 1024 * 1024
  private val lock = Object()
  private var inUse = 0L

  fun <T> withBytes(bytes: Long, block: () -> T): T {
    // An image larger than the whole budget still runs, but alone.
    val claim = bytes.coerceIn(1L, LIMIT_BYTES)
    synchronized(lock) {
      while (inUse + claim > LIMIT_BYTES) lock.wait()
      inUse += claim
    }
    try {
      return block()
    } finally {
      synchronized(lock) {
        inUse -= claim
        lock.notifyAll()
      }
    }
  }
}

private class ImageInput private constructor(
  private val file: File?,
  private val resolver: ContentResolver?,
  private val uri: Uri?,
) {
  fun open(): InputStream = file?.inputStream()
    ?: resolver!!.openInputStream(uri!!)
    ?: throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked item could not be opened")

  fun exif(): ExifInterface? = runCatching {
    if (file != null) return@runCatching ExifInterface(file)
    // A file descriptor is seekable, which some formats (HEIF) need; a plain stream is the fallback.
    resolver!!.openFileDescriptor(uri!!, "r")?.use { ExifInterface(it.fileDescriptor) }
      ?: open().use { ExifInterface(it) }
  }.getOrNull()

  @RequiresApi(Build.VERSION_CODES.P)
  fun decoderSource(): ImageDecoder.Source =
    if (file != null) ImageDecoder.createSource(file) else ImageDecoder.createSource(resolver!!, uri!!)

  companion object {
    fun of(file: File) = ImageInput(file, null, null)
    fun of(resolver: ContentResolver, uri: Uri) = ImageInput(null, resolver, uri)
  }
}

object ImageProcessor {
  /** Processes an image file in the cache folder. The file is replaced when the image is re-encoded. */
  fun process(context: Context, file: File, request: PickRequest, originalName: String?): NativePickedAsset =
    process(context, ImageInput.of(file), file, request, originalName)!!

  fun needsReencoding(request: PickRequest): Boolean =
    request.format != NativeOutputFormat.ORIGINAL || request.maxWidth > 0 || request.maxHeight > 0

  /**
   * Re-encodes a picked item straight from its URI, without copying the original first.
   * Returns null when the original file is to be kept as it is, which the caller then copies.
   */
  fun processPicked(context: Context, uri: Uri, request: PickRequest, originalName: String?): NativePickedAsset? =
    process(context, ImageInput.of(context.contentResolver, uri), null, request, originalName)

  private fun process(context: Context, input: ImageInput, sourceFile: File?, request: PickRequest, originalName: String?): NativePickedAsset? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    input.open().use { BitmapFactory.decodeStream(it, null, bounds) }
    val exif = input.exif()
    var storedWidth = bounds.outWidth
    var storedHeight = bounds.outHeight
    if (storedWidth <= 0 || storedHeight <= 0) {
      // HEIC before Android 9 has no decoder, but its EXIF block still states the size.
      storedWidth = exif?.getAttributeInt(ExifInterface.TAG_IMAGE_WIDTH, 0) ?: 0
      storedHeight = exif?.getAttributeInt(ExifInterface.TAG_IMAGE_LENGTH, 0) ?: 0
    }
    if (storedWidth <= 0 || storedHeight <= 0) {
      throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked file is not a readable image")
    }
    val orientation = exif?.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
      ?: ExifInterface.ORIENTATION_NORMAL
    // Orientations 5...8 rotate by 90 degrees, so the displayed width is the stored height.
    val rotated = orientation in 5..8
    val displayWidth = if (rotated) storedHeight else storedWidth
    val displayHeight = if (rotated) storedWidth else storedHeight

    val scale = minOf(
      1.0,
      if (request.maxWidth > 0) request.maxWidth / displayWidth else 1.0,
      if (request.maxHeight > 0) request.maxHeight / displayHeight else 1.0,
    )
    val exifJson = if (request.includeExif && exif != null) ExifJson.encode(exif, orientation) else null

    if (scale >= 1.0 && request.format == NativeOutputFormat.ORIGINAL) {
      return sourceFile?.let { asset(it, displayWidth.toDouble(), displayHeight.toDouble(), originalName, exifJson) }
    }
    if (bounds.outWidth <= 0) {
      throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "This device cannot decode ${bounds.outMimeType ?: "this image type"} to resize it")
    }

    val targetWidth = max(1, (displayWidth * scale).roundToInt())
    val targetHeight = max(1, (displayHeight * scale).roundToInt())
    val storedTargetWidth = if (rotated) targetHeight else targetWidth
    val storedTargetHeight = if (rotated) targetWidth else targetHeight

    // Decodes at the largest power-of-two reduction that still covers the target, never the full image.
    var sampleSize = 1
    while (storedWidth / (sampleSize * 2) >= storedTargetWidth && storedHeight / (sampleSize * 2) >= storedTargetHeight) {
      sampleSize *= 2
    }
    val targetBytes = 4L * targetWidth * targetHeight
    // ImageDecoder writes the oriented, scaled bitmap in one pass. BitmapFactory also keeps the sampled
    // decode, and a rotated copy, alive next to the result.
    val peakBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      targetBytes
    } else {
      4L * (storedWidth / sampleSize) * (storedHeight / sampleSize) +
        (if (sampleSize > 1 || scale < 1.0) targetBytes else 0L) +
        (if (orientation != ExifInterface.ORIENTATION_NORMAL) targetBytes else 0L)
    }
    val (compressFormat, extension) = outputFormat(request.format, bounds.outMimeType)
    val output = PickerCache.newFile(context, extension)
    val (width, height) = try {
      DecodeBudget.withBytes(peakBytes) {
        val oriented = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
          decodeOriented(input, targetWidth, targetHeight)
        } else {
          val decoded = input.open().use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sampleSize }) }
            ?: throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked image could not be decoded")
          val scaled = if (decoded.width != storedTargetWidth || decoded.height != storedTargetHeight) {
            Bitmap.createScaledBitmap(decoded, storedTargetWidth, storedTargetHeight, true).also { if (it !== decoded) decoded.recycle() }
          } else {
            decoded
          }
          applyOrientation(scaled, orientation)
        }
        try {
          output.outputStream().buffered().use { stream ->
            if (!oriented.compress(compressFormat, (request.quality * 100).roundToInt().coerceIn(0, 100), stream)) {
              throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The image could not be encoded")
            }
          }
          if (request.includeExif && exif != null) copyMetadata(exif, output)
          oriented.width.toDouble() to oriented.height.toDouble()
        } finally {
          oriented.recycle()
        }
      }
    } catch (error: Throwable) {
      output.delete()
      throw error
    }
    sourceFile?.delete()
    return asset(output, width, height, originalName, exifJson)
  }

  /** ImageDecoder applies the EXIF orientation itself, and its sizes are in the displayed orientation. */
  @RequiresApi(Build.VERSION_CODES.P)
  private fun decodeOriented(input: ImageInput, width: Int, height: Int): Bitmap = try {
    ImageDecoder.decodeBitmap(input.decoderSource()) { decoder, info, _ ->
      // Software memory, because hardware bitmaps cannot be encoded to a file.
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      if (info.size.width != width || info.size.height != height) decoder.setTargetSize(width, height)
    }
  } catch (error: java.io.IOException) {
    throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked image could not be decoded", error)
  }

  private fun asset(file: File, width: Double, height: Double, originalName: String?, exifJson: String?) = NativePickedAsset(
    path = file.path,
    uri = "file://${file.path}",
    kind = NativeMediaKind.IMAGE,
    mimeType = PickerCache.mimeTypeFor(file),
    width = width,
    height = height,
    fileSize = file.length().toDouble(),
    fileName = PickerCache.displayName(originalName, file),
    duration = 0.0,
    assetId = null,
    exifJson = exifJson,
  )

  /** Android cannot encode HEIC with Bitmap.compress, so HEIC falls back to JPEG, as on iOS devices without an encoder. */
  private fun outputFormat(format: NativeOutputFormat, sourceMimeType: String?): Pair<Bitmap.CompressFormat, String> = when (format) {
    NativeOutputFormat.PNG -> Bitmap.CompressFormat.PNG to "png"
    NativeOutputFormat.JPEG, NativeOutputFormat.HEIC -> Bitmap.CompressFormat.JPEG to "jpg"
    // Keep a PNG a PNG when resizing, so its transparency survives.
    NativeOutputFormat.ORIGINAL -> if (sourceMimeType == "image/png") Bitmap.CompressFormat.PNG to "png" else Bitmap.CompressFormat.JPEG to "jpg"
  }

  private fun applyOrientation(bitmap: Bitmap, orientation: Int): Bitmap {
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
      else -> return bitmap
    }
    val result = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    if (result !== bitmap) bitmap.recycle()
    return result
  }

  /** Copies the source metadata, minus the orientation the pixels now already carry. */
  private fun copyMetadata(source: ExifInterface, output: File) {
    runCatching {
      val target = ExifInterface(output)
      for (tag in ExifJson.allTags) {
        if (tag in ExifJson.sizeTags) continue
        source.getAttribute(tag)?.let { target.setAttribute(tag, it) }
      }
      target.setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL.toString())
      target.saveAttributes()
    }
  }
}

/**
 * EXIF as a JSON object in the same shape iOS reports: `Orientation` at the top, and `{TIFF}`, `{GPS}`
 * and `{Exif}` groups, so app code reads metadata the same way on both platforms.
 */
object ExifJson {
  val allTags: List<String> by lazy {
    ExifInterface::class.java.fields
      .filter { it.name.startsWith("TAG_") && it.type == String::class.java }
      .mapNotNull { runCatching { it.get(null) as String }.getOrNull() }
      .distinct()
  }

  val sizeTags = setOf(
    ExifInterface.TAG_IMAGE_WIDTH,
    ExifInterface.TAG_IMAGE_LENGTH,
    ExifInterface.TAG_PIXEL_X_DIMENSION,
    ExifInterface.TAG_PIXEL_Y_DIMENSION,
    ExifInterface.TAG_ORIENTATION,
    ExifInterface.TAG_THUMBNAIL_IMAGE_WIDTH,
    ExifInterface.TAG_THUMBNAIL_IMAGE_LENGTH,
  )

  private val tiffTags = setOf(
    ExifInterface.TAG_MAKE,
    ExifInterface.TAG_MODEL,
    ExifInterface.TAG_SOFTWARE,
    ExifInterface.TAG_DATETIME,
    ExifInterface.TAG_ARTIST,
    ExifInterface.TAG_COPYRIGHT,
    ExifInterface.TAG_IMAGE_DESCRIPTION,
  )

  fun encode(exif: ExifInterface, orientation: Int): String {
    val root = JSONObject()
    val tiff = JSONObject()
    val gps = JSONObject()
    val other = JSONObject()
    root.put("Orientation", orientation)
    for (tag in allTags) {
      if (tag == ExifInterface.TAG_ORIENTATION) continue
      val value = exif.getAttribute(tag) ?: continue
      when {
        tag in tiffTags -> tiff.put(tag, value)
        tag.startsWith("GPS") -> gps.put(tag.removePrefix("GPS"), value)
        else -> other.put(tag, value)
      }
    }
    // Decimal degrees, as iOS reports them, instead of EXIF's degree, minute, second rationals.
    exif.latLong?.let { (latitude, longitude) ->
      gps.put("Latitude", kotlin.math.abs(latitude))
      gps.put("LatitudeRef", if (latitude >= 0) "N" else "S")
      gps.put("Longitude", kotlin.math.abs(longitude))
      gps.put("LongitudeRef", if (longitude >= 0) "E" else "W")
    }
    if (tiff.length() > 0) root.put("{TIFF}", tiff)
    if (gps.length() > 0) root.put("{GPS}", gps)
    if (other.length() > 0) root.put("{Exif}", other)
    return root.toString()
  }

  private operator fun DoubleArray.component1() = this[0]
  private operator fun DoubleArray.component2() = this[1]
}

object VideoProcessor {
  fun describe(file: File, originalName: String?): NativePickedAsset {
    val retriever = android.media.MediaMetadataRetriever()
    try {
      retriever.setDataSource(file.path)
      val width = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toDoubleOrNull() ?: 0.0
      val height = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toDoubleOrNull() ?: 0.0
      val rotation = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull() ?: 0
      val durationMs = retriever.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION)?.toDoubleOrNull() ?: 0.0
      // A portrait recording is stored landscape with a rotation flag.
      val sideways = rotation == 90 || rotation == 270
      return NativePickedAsset(
        path = file.path,
        uri = "file://${file.path}",
        kind = NativeMediaKind.VIDEO,
        mimeType = PickerCache.mimeTypeFor(file),
        width = if (sideways) height else width,
        height = if (sideways) width else height,
        fileSize = file.length().toDouble(),
        fileName = PickerCache.displayName(originalName, file),
        duration = durationMs / 1000.0,
        assetId = null,
        exifJson = null,
      )
    } catch (error: Exception) {
      file.delete()
      throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked video could not be read: ${error.message}", error)
    } finally {
      retriever.release()
    }
  }
}

