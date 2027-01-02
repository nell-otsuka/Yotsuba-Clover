package com.yotsubaclover.android

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeProtocolTest {
    @Test
    fun parsesOpenRequestAndHandlesDefaults() {
        val req = BridgeProtocol.parseOpenRequest(
            """
            {
              "generation": 4,
              "streamUrl": "http://media.example.test:5175/api/playback/native-stream/t1",
              "startSec": 42.5,
              "paused": false,
              "volume": 85,
              "muted": false,
              "speed": 1.25,
              "isAnime": true,
              "audioTrack": 2,
              "subtitleTrack": 1,
              "subtitlesOff": false,
              "subtitleScale": 1.25,
              "subtitleLanguages": "en,eng",
              "subtitleUrls": ["http://media.example.test:5175/sub/1.vtt"]
            }
            """.trimIndent()
        )
        assertNotNull(req)
        assertEquals(4L, req!!.generation)
        assertEquals(42.5, req.startSec, 0.001)
        assertEquals(2, req.audioTrack)
        assertEquals(1, req.subtitleTrack)
        assertEquals(1, req.subtitleUrls.size)
        assertNull(BridgeProtocol.parseOpenRequest("{invalid"))
        assertNull(BridgeProtocol.parseOpenRequest("{}"))
    }

    @Test
    fun parsesSubtitleTrackAndViewportRect() {
        assertEquals(SubtitleTrackSpec.Off, BridgeProtocol.parseSubtitleTrack("""{"mode":"off"}"""))
        assertEquals(
            SubtitleTrackSpec.Embedded(3),
            BridgeProtocol.parseSubtitleTrack("""{"mode":"embedded","trackIndex":3}""")
        )
        assertEquals(
            SubtitleTrackSpec.External("http://media.example.test/s.vtt", "EN"),
            BridgeProtocol.parseSubtitleTrack("""{"mode":"external","url":"http://media.example.test/s.vtt","label":"EN"}""")
        )
        val rect = BridgeProtocol.parseViewportRect("""{"x":10,"y":20,"width":300,"height":180,"dpr":2,"visible":true}""")
        assertNotNull(rect)
        assertEquals(300.0, rect!!.width, 0.001)
        assertTrue(rect.visible)
    }

    @Test
    fun encodesEventsWithExpectedShape() {
        val stateJson = JSONObject(
            BridgeProtocol.encodeStateEvent(
                PlayerStateSnapshot(
                    generation = 7,
                    timeSec = 12.5,
                    durationSec = 1400.0,
                    bufferedSec = 120.0,
                    paused = false,
                    buffering = false,
                    speed = 1.0,
                    eof = false,
                    error = null
                )
            )
        )
        assertEquals("state", stateJson.getString("type"))
        val inner = stateJson.getJSONObject("state")
        assertEquals(7L, inner.getLong("generation"))
        assertEquals(12.5, inner.getDouble("timeSec"), 0.001)
        assertFalse(inner.getBoolean("paused"))
        assertTrue(BridgeProtocol.INJECTED_BRIDGE_JS.contains("__YOTSUBA_NATIVE_PLAYER__"))
    }
}
