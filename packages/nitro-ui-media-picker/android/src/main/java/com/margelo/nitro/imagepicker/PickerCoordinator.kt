package com.margelo.nitro.imagepicker

import android.app.Activity
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.io.File
import java.util.Collections

/**
 * Tracks the one pick in progress. The JS promise is resolved while the app's runtime is alive;
 * a pick that finishes after the runtime went away is saved for `getPendingResult()` instead.
 */
object PickerCoordinator {
  /** Enough to overlap copying and decoding without spiking memory on large selections. */
  private const val MAX_CONCURRENT_ITEMS = 3

  private class Waiter(val request: PickRequest, val promise: Promise<NativePickResult>)

  private val main = Handler(Looper.getMainLooper())
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val lock = Any()

  private var waiter: Waiter? = null
  /** Requests whose picker already returned and whose files are being processed. */
  private val inFlight = mutableMapOf<String, CompletableDeferred<Unit>>()
  /** Requests with an open picker or unprocessed result, which `getPendingResult()` waits for. */
  private val open = mutableMapOf<String, CompletableDeferred<Unit>>()
  /** Requests already resolved or saved, so a pick restored late is not processed twice. */
  private val settled = mutableSetOf<String>()

  fun start(activity: Activity?, request: PickRequest, promise: Promise<NativePickResult>) {
    if (activity !is ComponentActivity || activity.isFinishing) {
      throw PickerException(PickerErrorCode.E_NO_ACTIVITY, "There is no visible activity to open the picker from")
    }
    synchronized(lock) {
      if (waiter != null) throw PickerException(PickerErrorCode.E_BUSY, "Another picker is already open")
      waiter = Waiter(request, promise)
    }
    try {
      PickerHost.start(activity, request)
    } catch (error: Throwable) {
      synchronized(lock) { waiter = null }
      close(request.id)
      throw error
    }
  }

  /** Called when a pick starts, and again when it is restored after Android recreated the app. */
  fun opened(requestId: String) {
    synchronized(lock) {
      if (requestId !in settled) open.getOrPut(requestId) { CompletableDeferred() }
    }
  }

  fun isInFlight(requestId: String): Boolean = synchronized(lock) { inFlight.containsKey(requestId) }

  fun isSettled(requestId: String): Boolean = synchronized(lock) { requestId in settled }

  fun canceled(requestId: String) {
    settle(null, requestId, NativePickResult(canceled = true, assets = emptyArray()))
  }

  fun failed(requestId: String, error: Throwable) {
    val current = synchronized(lock) {
      waiter?.takeIf { it.request.id == requestId }?.also { waiter = null }
    }
    current?.promise?.reject(error)
    close(requestId)
  }

  /** Copies and processes the picked items, then runs [done] on the main thread. */
  fun picked(context: Context, request: PickRequest, uris: List<Uri>, done: () -> Unit) {
    run(context, request, done) { process(context, request, uris) }
  }

  fun captured(context: Context, request: PickRequest, file: File, done: () -> Unit) {
    run(context, request, done) {
      try {
        listOf(
          if (request.includesVideos) VideoProcessor.describe(file, null)
          else ImageProcessor.process(context, file, request, null),
        )
      } catch (error: Throwable) {
        file.delete()
        throw error
      }
    }
  }

  private fun run(context: Context, request: PickRequest, done: () -> Unit, work: suspend () -> List<NativePickedAsset>) {
    val deferred = CompletableDeferred<Unit>()
    synchronized(lock) { inFlight[request.id] = deferred }
    scope.launch {
      try {
        val assets = work()
        settle(context, request.id, NativePickResult(canceled = false, assets = assets.toTypedArray()))
      } catch (error: Throwable) {
        failed(request.id, error)
      } finally {
        synchronized(lock) { inFlight.remove(request.id) }
        deferred.complete(Unit)
        main.post(done)
      }
    }
  }

  /**
   * The app's JavaScript runtime ended, for example because Android destroyed its activity in the background.
   * Its promise can no longer be resolved, so the pick in progress goes to the pending store when it finishes.
   */
  fun runtimeEnded() {
    synchronized(lock) { waiter = null }
  }

  /**
   * Waits for every pick that is still open or being processed. A new runtime can start while the picker
   * of the previous one is still on screen, so `getPendingResult()` waits for it instead of missing it.
   */
  suspend fun awaitOpenPicks() {
    val pending = synchronized(lock) { open.values.toList() }
    pending.forEach { it.await() }
  }

  private fun settle(context: Context?, requestId: String, result: NativePickResult) {
    val current = synchronized(lock) {
      waiter?.takeIf { it.request.id == requestId }?.also { waiter = null }
    }
    if (current != null) {
      current.promise.resolve(result)
    } else if (!result.canceled && context != null) {
      // Nobody is waiting: this pick outlived the JavaScript that asked for it.
      PendingResultStore.save(context, result)
    }
    close(requestId)
  }

  /** Must run after the result is saved, so a `getPendingResult()` waiting on it finds the file. */
  private fun close(requestId: String) {
    val deferred = synchronized(lock) {
      settled.add(requestId)
      open.remove(requestId)
    }
    deferred?.complete(Unit)
  }

  private suspend fun process(context: Context, request: PickRequest, uris: List<Uri>): List<NativePickedAsset> {
    val semaphore = Semaphore(MAX_CONCURRENT_ITEMS)
    val written = Collections.synchronizedList(mutableListOf<String>())
    try {
      return coroutineScope {
        uris.map { uri ->
          async {
            semaphore.withPermit {
              processOne(context, request, uri).also { written.add(it.path) }
            }
          }
        }.awaitAll()
      }
    } catch (error: Throwable) {
      // A failed pick leaves nothing behind in the cache folder.
      written.forEach { File(it).delete() }
      throw error
    }
  }

  private fun processOne(context: Context, request: PickRequest, uri: Uri): NativePickedAsset {
    val resolver = context.contentResolver
    val mimeType = resolver.getType(uri)
    val displayName = runCatching {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0) else null
      }
    }.getOrNull()
    val isVideo = mimeType?.startsWith("video/") == true
    if (isVideo && !request.includesVideos || !isVideo && !request.includesImages) {
      throw PickerException(PickerErrorCode.E_UNSUPPORTED_MEDIA, "The picked item has an unsupported type: $mimeType")
    }
    // An image that is re-encoded anyway is decoded straight from the picker, so the original is never
    // written to disk. It is copied only when it is kept as it is.
    if (!isVideo && ImageProcessor.needsReencoding(request)) {
      val asset = try {
        ImageProcessor.processPicked(context, uri, request, displayName)
      } catch (error: PickerException) {
        throw error
      } catch (error: Exception) {
        throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked image could not be processed: ${error.message}", error)
      }
      if (asset != null) return asset
    }
    val file = copy(context, uri, mimeType, displayName)
    try {
      return if (isVideo) VideoProcessor.describe(file, displayName) else ImageProcessor.process(context, file, request, displayName)
    } catch (error: Throwable) {
      file.delete()
      throw error
    }
  }

  /** Streams the picked item into the cache folder, without holding the whole file in memory. */
  private fun copy(context: Context, uri: Uri, mimeType: String?, displayName: String?): File {
    val resolver = context.contentResolver
    val extension = PickerCache.extensionFor(mimeType).ifEmpty { displayName?.substringAfterLast('.', "") ?: "" }
    val file = PickerCache.newFile(context, extension)
    try {
      // A whole-file descriptor lets the kernel copy directly. Providers that only serve part of a file
      // (or none) refuse it, and are read as a stream instead.
      val descriptor = runCatching { resolver.openFileDescriptor(uri, "r") }.getOrNull()
      if (descriptor != null) {
        ParcelFileDescriptor.AutoCloseInputStream(descriptor).use { source ->
          file.outputStream().use { target ->
            val size = descriptor.statSize
            if (size > 0) {
              val input = source.channel
              val output = target.channel
              var position = 0L
              while (position < size) {
                val moved = input.transferTo(position, size - position, output)
                if (moved <= 0) break
                position += moved
              }
              if (position < size) throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked item ended early")
            } else {
              // A pipe, for example when the provider strips location data on the fly, has no size.
              source.copyTo(target, bufferSize = 256 * 1024)
            }
          }
        }
      } else {
        val input = resolver.openInputStream(uri)
          ?: throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked item could not be opened")
        input.use { source -> file.outputStream().use { target -> source.copyTo(target, bufferSize = 256 * 1024) } }
      }
    } catch (error: PickerException) {
      file.delete()
      throw error
    } catch (error: Exception) {
      file.delete()
      throw PickerException(PickerErrorCode.E_PROCESSING_FAILED, "The picked item could not be copied: ${error.message}", error)
    }
    return file
  }
}
