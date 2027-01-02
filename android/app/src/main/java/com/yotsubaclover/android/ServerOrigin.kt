package com.yotsubaclover.android

import java.net.URI

object ServerOrigin {
    private val SCHEME_RE = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://")
    private val BAD_SCHEME_RE =
        Regex("^(javascript|data|file|vbscript|about):", RegexOption.IGNORE_CASE)

    fun normalizeServerUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        return if (SCHEME_RE.containsMatchIn(trimmed) || BAD_SCHEME_RE.containsMatchIn(trimmed)) {
            trimmed
        } else {
            "http://$trimmed"
        }
    }

    fun parseServerOrigin(raw: String): Result<String> {
        val candidate = normalizeServerUrl(raw)
        if (candidate.isEmpty()) {
            return Result.failure(IllegalArgumentException("Enter a server address"))
        }
        if (candidate.any { it.isWhitespace() }) {
            return Result.failure(IllegalArgumentException("This is not an address"))
        }
        return try {
            val uri = URI(candidate)
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") {
                return Result.failure(IllegalArgumentException("Server address must use http or https"))
            }
            val host = uri.host
            if (host.isNullOrBlank()) {
                return Result.failure(IllegalArgumentException("This is not an address"))
            }
            if (!uri.rawUserInfo.isNullOrEmpty()) {
                return Result.failure(
                    IllegalArgumentException("Enter the address without a username or password")
                )
            }
            val formattedHost = if (host.contains(':') && !host.startsWith('[')) "[$host]" else host
            val portPart = when {
                uri.port == -1 -> ""
                scheme == "http" && uri.port == 80 -> ""
                scheme == "https" && uri.port == 443 -> ""
                else -> ":${uri.port}"
            }
            Result.success("$scheme://${formattedHost.lowercase()}$portPart")
        } catch (_: Exception) {
            Result.failure(IllegalArgumentException("This is not an address"))
        }
    }

    fun isOriginAllowed(url: String, allowedOrigin: String?): Boolean {
        if (allowedOrigin.isNullOrBlank()) return false
        val parsed = parseServerOrigin(url).getOrNull() ?: return false
        val expected = parseServerOrigin(allowedOrigin).getOrNull() ?: return false
        return parsed == expected
    }

    fun isStreamUrlAllowed(streamUrl: String, allowedOrigin: String?): Boolean {
        return isOriginAllowed(streamUrl, allowedOrigin)
    }
}
