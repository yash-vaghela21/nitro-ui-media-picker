package com.margelo.nitro.mediapicker

import android.content.Context
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.UUID

/** Every file the package writes lives in one cache folder, so `clearCache()` can remove them all. */
object PickerCache {
  fun directory(context: Context): File = File(context.cacheDir, "nitro-ui-media-picker")

  fun newFile(context: Context, extension: String): File {
    val directory = directory(context)
    directory.mkdirs()
    val ext = extension.lowercase(Locale.ROOT)
    return File(directory, if (ext.isEmpty()) UUID.randomUUID().toString() else "${UUID.randomUUID()}.$ext")
  }

  fun clear(context: Context) {
    directory(context).deleteRecursively()
  }

  fun extensionFor(mimeType: String?): String {
    if (mimeType == null) return ""
    return when (mimeType) {
      "image/jpeg" -> "jpg"
      "image/heic", "image/heif" -> "heic"
      else -> MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType) ?: ""
    }
  }

  fun mimeTypeFor(file: File): String {
    val ext = file.extension.lowercase(Locale.ROOT)
    return when (ext) {
      "jpg", "jpeg" -> "image/jpeg"
      "heic", "heif" -> "image/heic"
      else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }
  }

  /** A readable name such as `IMG_0042.jpg`, falling back to the written file's name. */
  fun displayName(original: String?, written: File): String {
    if (original.isNullOrEmpty()) return written.name
    val base = original.substringBeforeLast('.', original)
    return if (written.extension.isEmpty()) base else "$base.${written.extension}"
  }
}

/**
 * Holds a pick that finished while no JavaScript was waiting for it (the app's runtime went away),
 * until the app asks for it with `getPendingResult()`.
 */
object PendingResultStore {
  private fun file(context: Context) = File(File(context.filesDir, "nitro-ui-media-picker"), "pending-result.json")

  @Synchronized
  fun save(context: Context, result: NativePickResult) {
    val target = file(context)
    target.parentFile?.mkdirs()
    val temporary = File(target.parentFile, "${target.name}.tmp")
    temporary.writeText(toJson(result).toString())
    // Replacing in one rename means a crash never leaves half a result behind.
    if (!temporary.renameTo(target)) {
      target.delete()
      temporary.renameTo(target)
    }
  }

  @Synchronized
  fun take(context: Context): NativePickResult? {
    val source = file(context)
    if (!source.exists()) return null
    val result = runCatching { fromJson(JSONObject(source.readText())) }.getOrNull()
    source.delete()
    return result?.copy(assets = result.assets.filter { File(it.path).exists() }.toTypedArray())
  }

  private fun toJson(result: NativePickResult) = JSONObject().apply {
    put("canceled", result.canceled)
    put("assets", JSONArray().apply {
      for (asset in result.assets) {
        put(JSONObject().apply {
          put("path", asset.path)
          put("uri", asset.uri)
          put("kind", asset.kind.value)
          put("mimeType", asset.mimeType)
          put("width", asset.width)
          put("height", asset.height)
          put("fileSize", asset.fileSize)
          put("fileName", asset.fileName)
          put("duration", asset.duration)
          asset.assetId?.let { put("assetId", it) }
          asset.exifJson?.let { put("exifJson", it) }
        })
      }
    })
  }

  private fun fromJson(json: JSONObject): NativePickResult {
    val array = json.getJSONArray("assets")
    val assets = Array(array.length()) { index ->
      val item = array.getJSONObject(index)
      NativePickedAsset(
        path = item.getString("path"),
        uri = item.getString("uri"),
        kind = NativeMediaKind.entries.first { it.value == item.getInt("kind") },
        mimeType = item.getString("mimeType"),
        width = item.getDouble("width"),
        height = item.getDouble("height"),
        fileSize = item.getDouble("fileSize"),
        fileName = item.getString("fileName"),
        duration = item.getDouble("duration"),
        assetId = item.optString("assetId").ifEmpty { null },
        exifJson = item.optString("exifJson").ifEmpty { null },
      )
    }
    return NativePickResult(canceled = json.getBoolean("canceled"), assets = assets)
  }
}
