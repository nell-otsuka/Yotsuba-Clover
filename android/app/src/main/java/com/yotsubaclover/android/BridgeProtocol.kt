package com.yotsubaclover.android

import org.json.JSONArray
import org.json.JSONObject

data class OpenRequest(
    val generation: Long,
    val streamUrl: String,
    val startSec: Double,
    val paused: Boolean,
    val volume: Double,
    val muted: Boolean,
    val speed: Double,
    val isAnime: Boolean,
    val audioTrack: Int?,
    val subtitleTrack: Int?,
    val subtitlesOff: Boolean,
    val subtitleScale: Double,
    val subtitleLanguages: String,
    val subtitleUrls: List<String>
)

sealed class SubtitleTrackSpec {
    data object Off : SubtitleTrackSpec()
    data class Embedded(val trackIndex: Int) : SubtitleTrackSpec()
    data class External(val url: String, val label: String?) : SubtitleTrackSpec()
}

data class PlayerStateSnapshot(
    val generation: Long,
    val timeSec: Double,
    val durationSec: Double?,
    val bufferedSec: Double?,
    val paused: Boolean,
    val buffering: Boolean,
    val speed: Double?,
    val eof: Boolean,
    val error: String?
)

object BridgeProtocol {
    fun parseOpenRequest(json: String): OpenRequest? {
        return try {
            val obj = JSONObject(json)
            val streamUrl = obj.optString("streamUrl", "").trim()
            if (streamUrl.isEmpty()) return null
            val urlsArray = obj.optJSONArray("subtitleUrls") ?: JSONArray()
            val urls = buildList {
                for (i in 0 until urlsArray.length()) {
                    val value = urlsArray.optString(i, "").trim()
                    if (value.isNotEmpty()) add(value)
                }
            }
            val audio = if (obj.has("audioTrack") && !obj.isNull("audioTrack")) {
                obj.optInt("audioTrack").takeIf { it > 0 }
            } else {
                null
            }
            val sub = if (obj.has("subtitleTrack") && !obj.isNull("subtitleTrack")) {
                obj.optInt("subtitleTrack").takeIf { it > 0 }
            } else {
                null
            }
            OpenRequest(
                generation = obj.optLong("generation", 0L),
                streamUrl = streamUrl,
                startSec = obj.optDouble("startSec", 0.0).coerceAtLeast(0.0),
                paused = obj.optBoolean("paused", false),
                volume = obj.optDouble("volume", 100.0).coerceIn(0.0, 100.0),
                muted = obj.optBoolean("muted", false),
                speed = obj.optDouble("speed", 1.0).let { if (it.isFinite() && it > 0.0) it else 1.0 },
                isAnime = obj.optBoolean("isAnime", false),
                audioTrack = audio,
                subtitleTrack = sub,
                subtitlesOff = obj.optBoolean("subtitlesOff", false),
                subtitleScale = obj.optDouble("subtitleScale", 1.0).let {
                    if (it.isFinite() && it > 0.0) it else 1.0
                },
                subtitleLanguages = obj.optString("subtitleLanguages", ""),
                subtitleUrls = urls
            )
        } catch (_: Exception) {
            null
        }
    }

    fun parseSubtitleTrack(json: String): SubtitleTrackSpec {
        return try {
            val obj = JSONObject(json)
            when (obj.optString("mode", "off")) {
                "embedded" -> {
                    val index = obj.optInt("trackIndex", -1)
                    if (index > 0) SubtitleTrackSpec.Embedded(index) else SubtitleTrackSpec.Off
                }
                "external" -> {
                    val url = obj.optString("url", "").trim()
                    if (url.isNotEmpty()) {
                        val label = obj.optString("label", "").takeIf { it.isNotBlank() }
                        SubtitleTrackSpec.External(url, label)
                    } else {
                        SubtitleTrackSpec.Off
                    }
                }
                else -> SubtitleTrackSpec.Off
            }
        } catch (_: Exception) {
            SubtitleTrackSpec.Off
        }
    }

    fun parseViewportRect(json: String): ViewportRect? {
        return try {
            val obj = JSONObject(json)
            ViewportRect(
                x = obj.optDouble("x", 0.0).let { if (it.isFinite()) it else 0.0 },
                y = obj.optDouble("y", 0.0).let { if (it.isFinite()) it else 0.0 },
                width = obj.optDouble("width", 0.0).let { if (it.isFinite()) it else 0.0 },
                height = obj.optDouble("height", 0.0).let { if (it.isFinite()) it else 0.0 },
                dpr = obj.optDouble("dpr", 1.0).let { if (it.isFinite() && it > 0.0) it else 1.0 },
                visible = obj.optBoolean("visible", false)
            )
        } catch (_: Exception) {
            null
        }
    }

    fun encodeStateEvent(state: PlayerStateSnapshot): String {
        val inner = JSONObject().apply {
            put("generation", state.generation)
            put("timeSec", if (state.timeSec.isFinite()) state.timeSec else 0.0)
            if (state.durationSec != null && state.durationSec.isFinite() && state.durationSec > 0.0) {
                put("durationSec", state.durationSec)
            }
            if (state.bufferedSec != null && state.bufferedSec.isFinite() && state.bufferedSec >= 0.0) {
                put("bufferedSec", state.bufferedSec)
            }
            put("paused", state.paused)
            put("buffering", state.buffering)
            if (state.speed != null && state.speed.isFinite() && state.speed > 0.0) {
                put("speed", state.speed)
            }
            put("eof", state.eof)
            if (!state.error.isNullOrBlank()) {
                put("error", state.error)
            }
        }
        return JSONObject().apply {
            put("type", "state")
            put("state", inner)
        }.toString()
    }

    fun encodePipEvent(inPip: Boolean): String {
        return JSONObject().apply {
            put("type", "pip")
            put("inPip", inPip)
        }.toString()
    }

    fun encodeFullscreenEvent(isFullscreen: Boolean): String {
        return JSONObject().apply {
            put("type", "fullscreen")
            put("isFullscreen", isFullscreen)
        }.toString()
    }

    fun encodeViewerPauseEvent(paused: Boolean, positionSec: Double): String {
        return JSONObject().apply {
            put("type", "viewerPause")
            put("paused", paused)
            put("positionSec", if (positionSec.isFinite()) positionSec else 0.0)
        }.toString()
    }

    val INJECTED_BRIDGE_JS: String = """
        (function () {
          if (window.__YOTSUBA_NATIVE_PLAYER__) return;
          var listeners = new Set();
          var pending = new Map();
          var nextId = 1;

          window.__yotsubaNativeEvent = function (payload) {
            try {
              var event = typeof payload === 'string' ? JSON.parse(payload) : payload;
              listeners.forEach(function (fn) {
                try { fn(event); } catch (_err) {}
              });
            } catch (_err) {}
          };

          window.__yotsubaResolve = function (id, value) {
            var resolver = pending.get(id);
            if (!resolver) return;
            pending.delete(id);
            resolver(value === undefined ? null : value);
          };

          function callHost(method, arg) {
            var host = window.YotsubaAndroid;
            if (!host || typeof host[method] !== 'function') return;
            if (arg === undefined) host[method]();
            else host[method](arg);
          }

          window.__YOTSUBA_NATIVE_PLAYER__ = {
            capabilities: {
              pip: true,
              fullscreen: true,
              screenshot: true,
              switchServer: true
            },
            open: function (req) {
              callHost('open', JSON.stringify(req));
            },
            setPaused: function (paused) {
              callHost('setPaused', Boolean(paused));
            },
            seek: function (sec) {
              callHost('seek', Number(sec));
            },
            setSpeed: function (rate) {
              callHost('setSpeed', Number(rate));
            },
            setVolume: function (volume, muted) {
              callHost('setVolume', JSON.stringify({ volume: Number(volume), muted: Boolean(muted) }));
            },
            setAudioTrack: function (trackInFile) {
              callHost('setAudioTrack', trackInFile == null ? -1 : Number(trackInFile));
            },
            setSubtitleTrack: function (track) {
              callHost('setSubtitleTrack', JSON.stringify(track || { mode: 'off' }));
            },
            setSubtitleScale: function (scale) {
              callHost('setSubtitleScale', Number(scale));
            },
            setViewportRect: function (rect) {
              callHost('setViewportRect', JSON.stringify(rect));
            },
            setFullscreen: function (fullscreen) {
              callHost('setFullscreen', Boolean(fullscreen));
            },
            enterPip: function () {
              callHost('enterPip');
            },
            captureFrame: function () {
              return new Promise(function (resolve) {
                var host = window.YotsubaAndroid;
                if (!host || typeof host.captureFrame !== 'function') {
                  resolve(null);
                  return;
                }
                var id = nextId++;
                pending.set(id, resolve);
                host.captureFrame(id);
                setTimeout(function () {
                  if (pending.has(id)) {
                    pending.delete(id);
                    resolve(null);
                  }
                }, 4000);
              });
            },
            openServerPicker: function () {
              callHost('openServerPicker');
            },
            close: function () {
              callHost('close');
            },
            subscribe: function (listener) {
              listeners.add(listener);
              return function () { listeners.delete(listener); };
            }
          };
        })();
    """.trimIndent()
}
