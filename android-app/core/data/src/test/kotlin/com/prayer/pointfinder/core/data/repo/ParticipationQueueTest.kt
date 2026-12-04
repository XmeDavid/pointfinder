package com.prayer.pointfinder.core.data.repo

import android.content.Context
import androidx.room.Room
import com.prayer.pointfinder.core.data.local.CompanionDatabase
import com.prayer.pointfinder.core.data.local.MIGRATION_8_9
import com.prayer.pointfinder.core.model.AuthType
import com.prayer.pointfinder.core.model.GameStatus
import com.prayer.pointfinder.core.model.PlayerAuthResponse
import com.prayer.pointfinder.core.model.PendingMediaItem
import com.prayer.pointfinder.core.network.CompanionApi
import com.prayer.pointfinder.core.network.participation
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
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
    fun `discard wins against a late transport failure but permits a fresh session`() = runTest {
        val entered = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        coEvery { api.submitAnswer(any(), any(), any()) } coAnswers {
            entered.complete(Unit)
            release.await()
            throw IOException("offline")
        }
        val late = async { runCatching { repo.submitText(owner, "base", "c", "late", online = true) } }
        entered.await()
        repo.clearAll(discardQueueFor = owner)
        val fresh = repo.submitText(owner.copy(token = "renewed"), "base", "c", "fresh", online = false)
        release.complete(Unit)
        assertTrue(late.await().isFailure)
        assertEquals(listOf(fresh.response.id), repo.pendingActions(owner).map { it.id })
    }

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
        repeat(6) { assertEquals(QueueSyncResult.CredentialsRejected, repo.trySyncPendingActions(owner)) }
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

    private val join = PlayerAuthResponse(owner.token,
        PlayerAuthResponse.PlayerInfo(owner.playerId, "Player", "device"),
        PlayerAuthResponse.TeamInfo(owner.teamId, "team", "blue"),
        PlayerAuthResponse.GameInfo(owner.gameId, "game", "", GameStatus.LIVE))

    private fun store() = SessionStore(context, context.getSharedPreferences("test-tokens", Context.MODE_PRIVATE))

    @Test
    fun `interrupted acknowledged erase finishes before restoring a player or replaying work`() = runTest {
        val store = store()
        val original = store.savePlayerSession(join)
        repo.submitText(owner, "b", "c", "answer", false)
        var acknowledged = false
        val interruption = runCatching {
            store.departPlayer(original, remote = { acknowledged = true }, discard = { error("interrupted local cleanup") })
        }
        assertTrue(acknowledged && interruption.isFailure)
        val restored = store()
        restored.resumeDeparture { repo.clearAll(discardQueueFor = it) }
        assertEquals(AuthType.None, restored.currentAuthType())
        assertTrue(repo.pendingActions(owner).isEmpty())
    }

    @Test
    fun `delayed erase completion cannot clear a successor even with the same bearer`() = runTest {
        val store = store()
        val original = store.savePlayerSession(join)
        val entered = CompletableDeferred<Unit>()
        val acknowledge = CompletableDeferred<Unit>()
        val erase = async { store.departPlayer(original, discard = {}, remote = { entered.complete(Unit); acknowledge.await() }) }
        entered.await()
        val replacement = async { store.savePlayerSession(join) }
        acknowledge.complete(Unit)
        erase.await()
        val current = replacement.await()
        assertFalse(current.sameSession(original))
        assertTrue(runCatching { store.expirePlayer(original) }.isFailure)
        assertEquals(current, store.currentAuthType())
    }

    @Test
    fun `rejected erase preserves work and late media cannot enter a replacement session`() = runTest {
        val store = store()
        val original = store.savePlayerSession(join)
        val fenced = PlayerRepository(api, db, context, store)
        val saved = fenced.submitText(original, "b", "c", "answer", false)
        runCatching { store.departPlayer(original, discard = { repo.clearAll(owner) }, remote = { throw IOException("unavailable") }) }
        store.resumeDeparture { error("failed remote request did not authorize a later discard") }
        assertEquals(saved.response.id, fenced.pendingActions(owner).single().id)
        store.markRejected(original)
        assertEquals(original.sessionId, store().rejectedSessionId.first())
        store.expirePlayer(original)
        assertTrue(store().needsPlayerRecovery())
        val renewed = store.savePlayerSession(join)
        assertFalse(original.sameSession(renewed))
        store.markRejected(original)
        assertNull(store.rejectedSessionId.first())
        val staged = context.filesDir.resolve("pending-media").apply { mkdirs() }.resolve("late").apply { writeText("media") }
        val item = PendingMediaItem(staged.path, null, "image/jpeg", staged.length())
        assertTrue(runCatching { fenced.submitMultiMedia(original, "b", "c", "late", listOf(item)) }.isFailure)
        assertFalse(staged.exists())
        assertEquals(listOf(saved.response.id), fenced.pendingActions(owner).map { it.id })
        assertTrue(fenced.submitText(renewed, "b", "c", "fresh", false).queued)
    }

    @Test
    fun `partial staging is journaled before writing and never becomes replayable`() = runTest {
        val stage = context.filesDir.resolve("pending-media").apply { mkdirs() }.resolve("partial")
        val item = PendingMediaItem(stage.path, null, "image/jpeg", 8)
        val failure = runCatching {
            repo.submitMultiMedia(owner, "b", "c", "draft", listOf(item)) {
                assertEquals(item.localPath, db.pendingActionDao().cleanupJournal().single().mediaLocalPath)
                assertTrue(repo.pendingActions(owner).isEmpty())
                stage.writeText("partial")
                throw IOException("interrupted")
            }
        }
        assertTrue(failure.exceptionOrNull() is IOException)
        assertFalse(stage.exists())
        assertTrue(db.pendingActionDao().cleanupJournal().isEmpty())
    }

    @Test
    fun `resuming cleanup removes staged files but retains quarantined references and external originals`() = runTest {
        val stage = context.filesDir.resolve("pending-media").apply { mkdirs() }
        val held = stage.resolve("held").apply { writeText("held") }
        val unique = stage.resolve("owned").apply { writeText("owned") }
        val original = context.filesDir.resolve("original").apply { writeText("original") }
        val items = listOf(held, unique, original).map { PendingMediaItem(it.path, null, "image/jpeg", it.length()) }
        val id = repo.submitMultiMedia(owner, "b", "c", "notes", items).response.id
        val dao = db.pendingActionDao()
        dao.upsert(dao.findById(id)!!.copy(id = "legacy", playerId = null, teamId = null, mediaItemsJson = null))
        dao.markPermanentlyFailed(id, "fixture")
        dao.retireOwned(owner.gameId, owner.teamId, owner.playerId)
        assertFalse(repo.hasPermanentlyFailedActions(owner))
        PlayerRepository(api, db, context).finishCleanup()
        assertNull(dao.findById(id))
        assertTrue(held.exists()); assertTrue(original.exists()); assertFalse(unique.exists())
        assertEquals("notes", dao.findById("legacy")!!.answer)
    }

    @Test
    fun `replay reports the credential actually rejected on the wire`() = runTest {
        val store = mockk<SessionStore>(relaxed = true)
        repo.submitText(owner, "b", "c", "answer", false)
        val sent = owner.copy(token = "renewed-token", sessionId = "next-session")
        val raw = okhttp3.Response.Builder().request(okhttp3.Request.Builder().url("https://example.test/")
            .tag(com.prayer.pointfinder.core.network.PlayerSessionGuard::class.java, com.prayer.pointfinder.core.network.PlayerSessionGuard(sent))
            .header("Authorization", "Bearer renewed-token").build()).protocol(okhttp3.Protocol.HTTP_1_1)
            .code(401).message("expired").build()
        coEvery { api.submitAnswer(any(), any(), any()) } throws HttpException(Response.error<Unit>("".toResponseBody(), raw))
        val result = PlayerRepository(api, db, context, store).trySyncPendingActions(owner)
        assertEquals(QueueSyncResult.CredentialsRejected, result)
        coVerify { store.markRejected(sent) }
        assertEquals(0, repo.pendingActions(owner).single().retryCount)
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
        assertTrue(upgraded.hasQuarantine().first())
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
