package com.prayer.pointfinder

import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import android.net.Uri
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import com.prayer.pointfinder.core.model.JoinLink
import com.prayer.pointfinder.core.model.ThemeMode
import com.prayer.pointfinder.core.platform.NfcEventBus
import com.prayer.pointfinder.core.platform.NfcPayloadCodec
import com.prayer.pointfinder.core.platform.NfcService
import com.prayer.pointfinder.navigation.AppNavigation
import com.prayer.pointfinder.session.AppSessionViewModel
import com.prayer.pointfinder.ui.theme.PointFinderTheme
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : AppCompatActivity() {
    @Inject
    lateinit var nfcService: NfcService

    @Inject
    lateinit var nfcEventBus: NfcEventBus

    private val sessionViewModel: AppSessionViewModel by viewModels()
    private val pendingJoin = mutableStateOf<JoinLink?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Handle NFC intent that launched the app (cold start)
        handleIntent(intent)
        setContent {
            val sessionState by sessionViewModel.state.collectAsState()
            val darkTheme = when (sessionState.themeMode) {
                ThemeMode.SYSTEM -> isSystemInDarkTheme()
                ThemeMode.LIGHT -> false
                ThemeMode.DARK -> true
            }
            PointFinderTheme(darkTheme = darkTheme) {
                AppNavigation(joinLink = pendingJoin.value, onJoinLinkHandled = { pendingJoin.value = null })
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Use reader mode instead of foreground dispatch.
        // Reader mode uses a direct callback (no PendingIntent), which avoids
        // Background Activity Launch (BAL) restrictions on Android 14+/API 35.
        nfcService.enableReaderMode(this) { tag ->
            val payload = nfcService.parsePayloadFromTag(tag)
            nfcEventBus.emitDiscoveredTag(tag)
            if (payload != null) {
                nfcEventBus.emitScannedPayload(payload)
            } else {
                // A tag WAS discovered but the payload could not be parsed
                // (malformed URL, unsupported format, corrupted NDEF).
                // iOS parity: surface this as a user-visible error instead
                // of silently dropping. Write operations still see the raw
                // tag via `discoveredTags` and can proceed.
                nfcEventBus.emitInvalidPayload()
            }
        }
    }

    override fun onPause() {
        super.onPause()
        nfcService.disableReaderMode(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    /** Handle NFC and deep link intents. */
    private fun handleIntent(intent: Intent?) {
        if (intent == null) return

        when (intent.action) {
            Intent.ACTION_VIEW -> {
                JoinLink.parse(intent.dataString.orEmpty())?.let {
                    pendingJoin.value = it
                    return
                }
                // Dashboard deep link (email invite landing page) takes
                // priority: /dashboard isn't an NFC tag URL, so the base-id
                // extractor would have rejected it anyway. We still need to
                // emit a null baseId to avoid leaving a stale value from a
                // prior tag scan sitting in the event bus.
                if (isDashboardDeepLink(intent.data)) {
                    sessionViewModel.onDashboardDeepLink()
                    nfcEventBus.emitDeepLinkBaseId(null)
                    return
                }
                val baseId = extractBaseIdFromUri(intent.data)
                nfcEventBus.emitDeepLinkBaseId(baseId)
            }
            else -> {
                val scannedBaseId = nfcService.parseBaseIdFromIntent(intent)
                val hasTag = intent.hasExtra(NfcAdapter.EXTRA_TAG)
                if (hasTag) {
                    @Suppress("DEPRECATION")
                    val tag = intent.getParcelableExtra<Tag>(NfcAdapter.EXTRA_TAG)
                    if (tag != null) {
                        nfcEventBus.emitDiscoveredTag(tag)
                    }
                }
                if (scannedBaseId != null) {
                    nfcEventBus.emitScannedBaseId(scannedBaseId)
                } else if (hasTag) {
                    // Tag present but payload unreadable — surface as invalid
                    // rather than dropping silently. Mirrors iOS invalidData.
                    nfcEventBus.emitInvalidPayload()
                }
            }
        }
    }

    private fun extractBaseIdFromUri(uri: Uri?): String? {
        val path = uri?.path ?: return null
        if (!path.startsWith("/tag/")) return null
        val rawId = path.removePrefix("/tag/").trimEnd('/')
        return NfcPayloadCodec.normalizeBaseId(rawId)
    }

    /**
     * Email invite links direct to `https://pointfinder.{pt,ch}/dashboard`.
     * The native app catches the link (see AndroidManifest intent-filter)
     * and notifies the session VM so the operator home screen can reveal
     * pending invitations without bouncing out to the browser.
     */
    private fun isDashboardDeepLink(uri: Uri?): Boolean {
        if (uri == null) return false
        return DeepLinkRouter.isDashboardDeepLink(uri.host, uri.path)
    }

    /**
     * Pure helpers for deep link routing, extracted so they can be
     * exercised from plain JVM unit tests without instantiating
     * `android.net.Uri` (which requires Robolectric).
     */
    object DeepLinkRouter {
        private val ALLOWED_HOSTS = setOf("pointfinder.pt", "pointfinder.ch")
        private const val DASHBOARD_PATH = "/dashboard"

        fun isDashboardDeepLink(host: String?, path: String?): Boolean {
            if (host == null) return false
            val normalizedHost = host.lowercase()
            if (normalizedHost !in ALLOWED_HOSTS) return false
            return path == DASHBOARD_PATH
        }
    }
}
