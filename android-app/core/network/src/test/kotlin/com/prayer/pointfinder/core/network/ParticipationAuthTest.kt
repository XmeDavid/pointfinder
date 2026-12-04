package com.prayer.pointfinder.core.network

import com.prayer.pointfinder.core.model.AuthType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class ParticipationAuthTest {
    private val owner = AuthType.Player("owner-token", "player", "team", "game", "Player")
    private val request = Request.Builder().url("https://example.test/")
        .tag(PlayerParticipation::class.java, owner.participation).build()

    @Test
    fun `a queued request never borrows credentials after an identity change`() {
        var current = owner
        val provider = object : AuthTokenProvider {
            override fun currentToken(): String = error("Must use the checked identity's token")
            override fun authType(): AuthType = current
        }
        val sent = mutableListOf<String?>()
        val client = OkHttpClient.Builder().addInterceptor(AuthInterceptor(provider)).addInterceptor { chain ->
            assertEquals(current, chain.request().tag(PlayerSessionGuard::class.java)?.player)
            sent += chain.request().header("Authorization")
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(200).message("OK").body("".toResponseBody()).build()
        }.build()
        current = owner.copy(playerId = "other", token = "other-token")
        assertThrows(ParticipationChangedException::class.java) { client.newCall(request).execute().close() }
        current = owner.copy(token = "renewed-token")
        client.newCall(request).execute().close()
        val erase = Request.Builder().url("https://example.test/").delete()
            .tag(PlayerSessionGuard::class.java, PlayerSessionGuard(owner)).build()
        assertThrows(ParticipationChangedException::class.java) { client.newCall(erase).execute().close() }
        current = owner.copy(sessionId = "other-generation")
        assertThrows(ParticipationChangedException::class.java) { client.newCall(erase).execute().close() }
        current = owner
        client.newCall(erase).execute().close()
        assertEquals(listOf("Bearer renewed-token", "Bearer owner-token"), sent)
    }

    @Test
    fun `a rejected queued request cannot be retried with an operator token`() {
        val authenticator = TokenAuthenticator(object : TokenRefresher {
            override fun refreshTokenBlocking(): String = error("Must not refresh")
        })
        val response = Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(401).message("Expired").build()
        assertNull(authenticator.authenticate(null, response))
    }
}
