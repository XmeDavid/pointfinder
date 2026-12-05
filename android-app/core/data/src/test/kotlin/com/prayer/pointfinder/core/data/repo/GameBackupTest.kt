package com.prayer.pointfinder.core.data.repo

import com.prayer.pointfinder.core.network.ApiFactory
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class GameBackupTest {
    @get:Rule val folder = TemporaryFolder()

    private val legacy = """
        { "exportVersion":"1.0", "exportedAt":"2026-12-02T00:00:00Z",
          "game":{"name":"Floresta 🌲","description":"","uniformAssignment":false},
          "bases":[], "assignments":[], "teams":[], "challenges":[] }
    """.trimIndent() + "\r\n"
    private val quiz = legacy.replace("1.0", "1.1").replace("\"bases\":[]", """
        "bases":[{"tempId":"b1","name":"Start","description":"","lat":1,"lng":2,"hidden":false,"fixedChallengeTempId":"c1"}]
    """.trimIndent()).replace("\"challenges\":[]", """
        "quizHostChallengeTempIds":["c1"],"futureNumber":123456789012345678901234567890,
        "challenges":[{"tempId":"c1","title":"Quiz","description":"","content":"","completionContent":"",
          "answerType":"text","autoValidate":false,"correctAnswer":[],"points":1,"locationBound":false,
          "unlocksBaseTempIds":null,"quiz":{"hostBaseTempId":"b1","minPassMarks":1,
          "questions":[{"id":"621a1287-e7d6-4783-9038-e68d4d0e0bea","promptHtml":"Grün?","kind":"single_choice","weight":1,
          "options":[{"id":"a","text":"Ja","correct":true},{"id":"b","text":"Nein","correct":false}],"futureField":{"escaped":"\u0061"}}]}}]
    """.trimIndent())

    @Test fun `quiz export shares every server byte`() = runBlocking { roundTrip(quiz, checkExport = true) }

    @Test fun `ordinary 1_0 backup round trips unchanged`() = runBlocking { roundTrip(legacy, checkExport = true) }

    @Test fun `import sends the original picked file inside gameData`() = runBlocking { roundTrip(quiz, checkExport = false) }

    @Test fun `renaming a legacy import leaves original upload untouched`() = runBlocking { roundTrip(legacy, true, 200) }

    @Test fun `rename failure returns the already imported game`() = runBlocking { roundTrip(quiz, false, 400) }

    @Test fun `import rejects trailing content and non UTF8`() {
        for (invalid in listOf((legacy + ",\"orgId\":null").encodeToByteArray(), "[]".encodeToByteArray(), legacy.encodeToByteArray() + 0xff.toByte())) {
            assertThrows(Exception::class.java) { GameBackup.fromBytes(invalid) }
        }
    }

    private suspend fun roundTrip(json: String, checkExport: Boolean, renameStatus: Int? = null) {
        val bytes = json.encodeToByteArray()
        val media = "application/json".toMediaType()
        val uploads = mutableListOf<ByteArray>()
        val renames = mutableListOf<String>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val response = when (request.method to request.url.encodedPath) {
                "GET" to "/api/games/one/export" -> bytes.toResponseBody(media)
                "POST" to "/api/games/import" -> {
                    val buffer = Buffer()
                    requireNotNull(request.body).writeTo(buffer)
                    uploads += buffer.readByteArray()
                    """{"id":"two","name":"Floresta 🌲","description":"Keep this","status":"setup"}""".toResponseBody(media)
                }
                "PUT" to "/api/games/two" -> {
                    val buffer = Buffer()
                    requireNotNull(request.body).writeTo(buffer)
                    renames += buffer.readUtf8()
                    """{"id":"two","name":"Renamed","description":"Keep this","status":"setup"}""".toResponseBody(media)
                }
                else -> error("Unexpected ${request.method} ${request.url}")
            }
            val status = if (request.method == "PUT") renameStatus ?: 500 else 200
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("Response").body(response).build()
        }.build()
        val repository = OperatorRepository(ApiFactory.buildApi("https://example.test", client))
        val file = if (checkExport) {
            GameBackup.writeForSharing(repository.exportGame("one"), folder.root).also {
                assertArrayEquals("shared file", bytes, it.readBytes())
            }
        } else {
            folder.newFile("backup.json").also { it.writeBytes(bytes) }
        }
        val backup = GameBackup.fromBytes(file.readBytes())
        val result = repository.importGame(if (renameStatus == null) backup.name else "Renamed", backup)
        assertArrayEquals("uploaded gameData", ("{\"gameData\":" + json + "}").encodeToByteArray(), uploads.single())
        assertEquals("two", result.game.id)
        assertEquals(if (renameStatus == 200) "Renamed" else "Floresta 🌲", result.game.name)
        assertEquals(renameStatus == 400, result.renameError != null)
        if (renameStatus == null) assertEquals(emptyList<String>(), renames) else {
            val fields = Json.parseToJsonElement(renames.single()).jsonObject
            assertEquals(setOf("name", "description"), fields.keys)
            assertEquals("Renamed", fields["name"]?.jsonPrimitive?.content)
            assertEquals("Keep this", fields["description"]?.jsonPrimitive?.content)
        }
    }
}
