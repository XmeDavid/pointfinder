package com.prayer.pointfinder.core.data.repo

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.prayer.pointfinder.core.data.local.MediaReferences
import com.prayer.pointfinder.core.data.local.PendingActionDao
import com.prayer.pointfinder.core.model.PendingMediaItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException

internal class QueueMediaCleanup(private val dao: PendingActionDao, private val context: Context) {
    private data class Handles(val files: MutableSet<File> = mutableSetOf(), val uris: MutableSet<String> = mutableSetOf()) {
        fun add(path: String?, uri: String?) {
            path?.let { files.add(File(it).canonicalFile) }
            uri?.let(uris::add)
        }

        fun add(refs: MediaReferences) {
            add(refs.mediaLocalPath, refs.mediaSourceUri)
            refs.mediaItemsJson?.let { json ->
                Json.decodeFromString<List<PendingMediaItem>>(json).forEach { add(it.localPath, it.sourceUri) }
            }
        }
    }

    private suspend fun retained() = Handles().apply { dao.retainedMedia().forEach(::add) }

    suspend fun finishJournal() = withContext(Dispatchers.IO) {
        val entries = dao.cleanupJournal()
        if (entries.isEmpty()) return@withContext
        val keep = try { retained() } catch (_: SerializationException) { return@withContext } catch (_: IOException) { return@withContext }
        for (entry in entries) {
            val cleaned = try {
                release(Handles().apply { add(MediaReferences(entry.mediaLocalPath, entry.mediaSourceUri, entry.mediaItemsJson)) }, keep)
            } catch (_: SerializationException) { false } catch (_: IOException) { false } catch (_: SecurityException) { false }
            if (cleaned) dao.deleteById(entry.id)
        }
    }

    suspend fun releaseUnqueued(items: List<PendingMediaItem>) = withContext(Dispatchers.IO) {
        if (items.isNotEmpty()) release(Handles().apply { items.forEach { add(it.localPath, it.sourceUri) } }, retained())
    }

    private fun release(handles: Handles, keep: Handles): Boolean {
        val files = handles.files - keep.files
        if (files.isNotEmpty()) {
            val staging = File(context.filesDir, "pending-media").canonicalFile
            for (file in files) {
                if (file.parentFile == staging && file.isFile && !file.delete()) return false
            }
        }
        for (source in handles.uris - keep.uris) {
            val uri = Uri.parse(source)
            if (context.contentResolver.persistedUriPermissions.any { it.uri == uri && it.isReadPermission }) {
                context.contentResolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        }
        return true
    }
}
