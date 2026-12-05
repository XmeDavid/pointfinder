package com.prayer.pointfinder.core.model

import java.net.URI
import java.net.URLDecoder
import java.util.Locale

data class JoinLink(val code: String?, val baseId: String? = null) {
    companion object {
        fun url(code: String) = "https://pointfinder.pt/join?v=1&code=$code"

        fun parse(payload: String): JoinLink? {
            val uri = runCatching { URI(payload.trim()) }.getOrNull() ?: return null
            if (uri.scheme != "https" || uri.rawAuthority?.lowercase(Locale.ROOT) !in setOf("pointfinder.pt", "pointfinder.ch")) return null
            val path = Regex("/join(?:/([^/]+))?/?").matchEntire(uri.rawPath) ?: return null
            val segment = path.groupValues[1]
            if (segment.lowercase(Locale.ROOT) in setOf("account", "recover")) return null
            val params = uri.rawQuery.orEmpty().split('&').associate {
                it.substringBefore('=') to URLDecoder.decode(it.substringAfter('=', ""), "UTF-8")
            }
            if (params["v"]?.let { it != "1" } == true) return null
            val raw = params["code"] ?: params["joinCode"] ?: params["join_code"] ?: params["join"] ?: segment.takeIf { it.isNotEmpty() }
            params["base"]?.let { base ->
                if (params["v"] != "1" || raw != null || !Regex("[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}").matches(base)) return null
                return JoinLink(null, base.lowercase(Locale.ROOT))
            }
            if (raw == null) return JoinLink(null)
            return code(raw)?.let { JoinLink(it) }
        }

        fun code(raw: String): String? = raw.replace(Regex("[\\s-]"), "").uppercase(Locale.ROOT)
            .takeIf { Regex("[A-Z0-9]{4,32}").matches(it) }
    }
}
