package com.margelo.nitro.mediapicker

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/**
 * Lets the camera app write the capture into this package's cache folder.
 * A plain provider instead of AndroidX FileProvider, which needs an XML resource, and NitroUI
 * does not merge a module's resources into the app.
 */
open class CaptureFileProvider : ContentProvider() {
  override fun onCreate(): Boolean = true

  private fun fileFor(uri: Uri): File {
    val context = context ?: throw FileNotFoundException("No context")
    val name = uri.lastPathSegment
    // Only plain file names directly inside the cache folder, so no other file can be reached.
    if (uri.pathSegments.size != 1 || name == null || name.contains('/') || name.startsWith(".")) {
      throw FileNotFoundException("Unknown file")
    }
    return File(PickerCache.directory(context), name)
  }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor =
    ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.parseMode(mode))

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor {
    val file = fileFor(uri)
    val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
    val cursor = MatrixCursor(columns)
    cursor.addRow(columns.map { column ->
      when (column) {
        OpenableColumns.DISPLAY_NAME -> file.name
        OpenableColumns.SIZE -> file.length()
        else -> null
      }
    })
    return cursor
  }

  override fun getType(uri: Uri): String = PickerCache.mimeTypeFor(fileFor(uri))

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

  companion object {
    fun authority(context: Context) = "${context.packageName}.nitro-ui-media-picker.capture"

    fun uriFor(context: Context, file: File): Uri =
      Uri.Builder().scheme("content").authority(authority(context)).appendPath(file.name).build()
  }
}
