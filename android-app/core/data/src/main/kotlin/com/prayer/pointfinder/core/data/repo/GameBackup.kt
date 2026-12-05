package com.prayer.pointfinder.core.data.repo

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File

class GameBackup private constructor(val name: String, internal val importBody: ByteArray) {
    companion object {
        fun fromBytes(bytes: ByteArray): GameBackup {
            val root = Json.parseToJsonElement(bytes.decodeToString(throwOnInvalidSequence = true)).jsonObject
            val name = root.getValue("game").jsonObject.getValue("name").jsonPrimitive
            require(name.isString)
            return GameBackup(name.content, "{\"gameData\":".encodeToByteArray() + bytes + "}".encodeToByteArray())
        }

        fun writeForSharing(bytes: ByteArray, cacheDir: File): File {
            val directory = File(cacheDir, "game-exports")
            directory.mkdirs()
            return File.createTempFile("backup-", ".json", directory).also { it.writeBytes(bytes) }
        }
    }
}
