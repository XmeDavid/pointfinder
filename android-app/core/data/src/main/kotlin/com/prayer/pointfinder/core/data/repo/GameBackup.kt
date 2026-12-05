package com.prayer.pointfinder.core.data.repo

import com.prayer.pointfinder.core.i18n.R
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import java.io.ByteArrayOutputStream
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream

class GameImportException(val messageRes: Int) : Exception()

class GameBackup private constructor(val name: String, internal val importBody: ByteArray) {
    companion object {
        const val MAX_BYTES = 5 * 1024 * 1024
        private const val MAX_SHARES = 32
        private const val SHARE_LIFETIME_MS = 24 * 60 * 60 * 1000L
        private val exportName = Regex("backup-[a-zA-Z0-9-]+\\.json")
        private val readers = mutableMapOf<File, Int>()

        fun read(stream: InputStream): GameBackup {
            val bytes = ByteArrayOutputStream()
            val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
            while (true) {
                val count = stream.read(buffer, 0, minOf(buffer.size, MAX_BYTES + 1 - bytes.size()))
                if (count == -1) break
                if (bytes.size() + count > MAX_BYTES) throw GameImportException(R.string.error_import_size)
                bytes.write(buffer, 0, count)
            }
            return fromBytes(bytes.toByteArray())
        }

        fun fromBytes(bytes: ByteArray): GameBackup {
            if (bytes.size > MAX_BYTES) throw GameImportException(R.string.error_import_size)
            val root = Json.parseToJsonElement(bytes.decodeToString(throwOnInvalidSequence = true)).jsonObject
            val name = root.getValue("game").jsonObject.getValue("name").jsonPrimitive
            require(name.isString)
            return GameBackup(name.content, "{\"gameData\":".encodeToByteArray() + bytes + "}".encodeToByteArray())
        }

        @Synchronized
        fun writeForSharing(bytes: ByteArray, cacheDir: File): File {
            val directory = File(cacheDir, "game-exports")
            directory.mkdirs()
            pruneShares(cacheDir)
            val count = directory.list { _, name -> exportName.matches(name) }?.size ?: throw IOException("Cannot read export cache")
            if (count >= MAX_SHARES) {
                throw IOException("Export cache is full")
            }
            val file = File.createTempFile("backup-", ".json", directory)
            try {
                file.writeBytes(bytes)
                return file
            } catch (failure: Throwable) {
                file.delete()
                throw failure
            }
        }

        @Synchronized
        fun pruneShares(cacheDir: File) {
            val cutoff = System.currentTimeMillis() - SHARE_LIFETIME_MS
            File(cacheDir, "game-exports").listFiles { _, name -> exportName.matches(name) }?.forEach { file ->
                if (file.lastModified() <= cutoff && file !in readers) file.delete()
            }
        }

        @Synchronized
        fun <T> openSharedFile(cacheDir: File, name: String, open: (File, () -> Unit) -> T): T {
            if (!exportName.matches(name)) throw FileNotFoundException()
            val file = File(File(cacheDir, "game-exports"), name)
            readers[file] = readers.getOrDefault(file, 0) + 1
            try {
                return open(file) { releaseReader(file) }
            } catch (failure: Throwable) {
                releaseReader(file)
                throw failure
            }
        }

        @Synchronized
        private fun releaseReader(file: File) {
            val count = readers[file] ?: return
            if (count == 1) readers.remove(file) else readers[file] = count - 1
        }
    }
}
