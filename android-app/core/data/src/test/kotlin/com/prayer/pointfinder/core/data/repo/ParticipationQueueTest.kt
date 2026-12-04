package com.prayer.pointfinder.core.data.repo

import android.content.Context
import androidx.room.Room
import com.prayer.pointfinder.core.data.local.CompanionDatabase
import com.prayer.pointfinder.core.data.local.MIGRATION_8_9
import com.prayer.pointfinder.core.model.AuthType
import com.prayer.pointfinder.core.model.PendingMediaItem
import com.prayer.pointfinder.core.network.CompanionApi
import com.prayer.pointfinder.core.network.participation
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.flow.first
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import retrofit2.HttpException
import retrofit2.Response

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28], manifest = Config.NONE)
class ParticipationQueueTest {
    private val owner = AuthType.Player("first-token", "player", "team", "game", "Player")
    private val api = mockk<CompanionApi>(relaxed = true)
    private lateinit var context: Context
    private lateinit var db: CompanionDatabase
    private lateinit var repo: PlayerRepository

    @Before
    fun setUp() {
        context = RuntimeEnvironment.getApplication()
        db = Room.inMemoryDatabaseBuilder(context, CompanionDatabase::class.java).build()
        repo = PlayerRepository(api, db, context)
    }

    @After
    fun close() = db.close()

    @Test
    fun `only the original participation can replay its saved answer after rejoining`() = runTest {
        val saved = repo.submitText(owner, "base", "challenge", "answer", online = false)
        for (other in listOf(owner.copy(playerId = "other"), owner.copy(teamId = "other"), owner.copy(gameId = "other"))) {
            repo.trySyncPendingActions(other)
        }
        coVerify(exactly = 0) { api.submitAnswer(any(), any(), any()) }

        repo.trySyncPendingActions(owner.copy(token = "renewed-token"))
        coVerify(exactly = 1) { api.submitAnswer("game", match { it.idempotencyKey == saved.response.id }, owner.participation) }
        assertTrue(repo.pendingActions(owner).isEmpty())
    }

    @Test
    fun `expired session neither exhausts retries nor loses work on cache clear`() = runTest {
        val saved = repo.submitText(owner, "base", "challenge", "answer", online = false)
        coEvery { api.submitAnswer(any(), any(), owner.participation) } throws
            HttpException(Response.error<Unit>(401, "".toResponseBody()))
        repeat(6) { assertEquals(QueueSyncResult.AwaitingSession, repo.trySyncPendingActions(owner)) }
        repo.clearAll()
        val row = repo.pendingActions(owner).single()
        assertEquals(saved.response.id, row.id)
        assertEquals(0, row.retryCount)
        assertFalse(row.permanentlyFailed)
        coEvery { api.submitAnswer(any(), any(), owner.participation) } returns mockk()
        repo.trySyncPendingActions(owner.copy(token = "rejoined"))
        assertNull(db.pendingActionDao().findById(row.id))
    }

    @Test
    fun `another player can check in at the same base and discard only their own work`() = runTest {
        val other = owner.copy(playerId = "other")
        repo.checkIn(owner, "base", "tag", online = false)
        repo.checkIn(other, "base", "tag", online = false)
        assertEquals(1, repo.pendingCountFlow(owner).first())
        assertEquals(1, repo.pendingCountFlow(other).first())
        repo.clearAll(discardQueueFor = other)
        assertTrue(repo.pendingActions(other).isEmpty())
        assertEquals("tag", repo.pendingActions(owner).single().nfcToken)
    }

    @Test
    fun `both media formats stay with the owner including their local files`() = runTest {
        val media = context.filesDir.resolve("queued-file").apply { writeText("media") }
        val item = PendingMediaItem(localPath = media.path, contentType = "image/png", sizeBytes = media.length())
        repo.submitMedia(owner, "base", "challenge", "", item.contentType, item.sizeBytes, item.localPath, null, null)
        repo.submitMultiMedia(owner, "base", "challenge", "", listOf(item))
        repo.trySyncPendingActions(owner.copy(teamId = "other"))
        coVerify(exactly = 0) { api.createUploadSession(any(), any(), any()) }
        assertEquals(2, repo.pendingActions(owner).size)
        assertEquals("media", media.readText())
    }

    @Test
    fun `opening v8 preserves unowned work without displaying replaying or deleting it`() = runTest {
        val name = "upgrade.db"
        val resource = "com.prayer.pointfinder.core.data.local.CompanionDatabase/8.json"
        val schema = javaClass.classLoader!!.getResourceAsStream(resource)!!.bufferedReader().use {
            JSONObject(it.readText()).getJSONObject("database")
        }
        context.openOrCreateDatabase(name, Context.MODE_PRIVATE, null).use { old ->
            val entities = schema.getJSONArray("entities")
            for (index in 0 until entities.length()) {
                val entity = entities.getJSONObject(index)
                fun create(sql: String) = old.execSQL(sql.replace("\${TABLE_NAME}", entity.getString("tableName")))
                create(entity.getString("createSql"))
                val indices = entity.optJSONArray("indices") ?: continue
                for (position in 0 until indices.length()) create(indices.getJSONObject(position).getString("createSql"))
            }
            old.execSQL("INSERT INTO pending_actions (id,type,gameId,baseId,answer,createdAtEpochMs,retryCount,requiresReselect,permanentlyFailed) VALUES ('legacy','submission','game','base','saved',1,2,0,0)")
            old.version = 8
        }
        db.close()
        db = Room.databaseBuilder(context, CompanionDatabase::class.java, name).addMigrations(MIGRATION_8_9).build()
        val upgraded = PlayerRepository(api, db, context)
        assertTrue(upgraded.pendingActions(owner).isEmpty())
        upgraded.trySyncPendingActions(owner)
        upgraded.clearAll(discardQueueFor = owner)
        coVerify(exactly = 0) { api.submitAnswer(any(), any(), any()) }
        val legacy = db.pendingActionDao().findById("legacy")!!
        assertEquals("saved", legacy.answer)
        assertEquals(2, legacy.retryCount)
        assertNull(legacy.playerId)
        assertNull(legacy.teamId)
    }
}
