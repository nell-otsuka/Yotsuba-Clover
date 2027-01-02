package com.yotsubaclover.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerOriginTest {
    @Test
    fun normalizesAndParsesOrigins() {
        assertEquals("http://media.example.test:5175", ServerOrigin.parseServerOrigin("media.example.test:5175/").getOrThrow())
        assertEquals("https://media.example.test", ServerOrigin.parseServerOrigin("https://media.example.test:443/app").getOrThrow())
        assertEquals("http://127.0.0.1:5175", ServerOrigin.parseServerOrigin("http://127.0.0.1:5175").getOrThrow())
    }

    @Test
    fun rejectsCredentialsWhitespaceAndInvalidSchemes() {
        assertTrue(ServerOrigin.parseServerOrigin("").isFailure)
        assertTrue(ServerOrigin.parseServerOrigin("http://bad host:5175").isFailure)
        assertTrue(ServerOrigin.parseServerOrigin("http://user:pass@media.example.com:5175").isFailure)
        assertTrue(ServerOrigin.parseServerOrigin("ftp://media.example.test").isFailure)
        assertTrue(ServerOrigin.parseServerOrigin("javascript:alert(1)").isFailure)
    }

    @Test
    fun enforcesExactOriginAndStreamAllowList() {
        val origin = "http://media.example.test:5175"
        assertTrue(ServerOrigin.isOriginAllowed("$origin/watch/jf-1", origin))
        assertTrue(ServerOrigin.isStreamUrlAllowed("$origin/api/playback/native-stream/abc", origin))
        assertFalse(ServerOrigin.isOriginAllowed("https://media.example.test:5175/watch/jf-1", origin))
        assertFalse(ServerOrigin.isOriginAllowed("http://other.example.test:5175/watch/jf-1", origin))
        assertFalse(ServerOrigin.isStreamUrlAllowed("http://evil.example.test/video.mp4", origin))
        assertFalse(ServerOrigin.isOriginAllowed("$origin/home", null))
    }
}
