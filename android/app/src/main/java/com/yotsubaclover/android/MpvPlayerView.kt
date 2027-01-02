package com.yotsubaclover.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import android.view.Surface
import android.view.TextureView
import dev.jdtech.mpv.MPVLib
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean

class MpvPlayerView(
    context: Context,
    private val onState: (PlayerStateSnapshot) -> Unit
) : TextureView(context), TextureView.SurfaceTextureListener, MPVLib.EventObserver {
    companion object {
        private const val TAG = "YotsubaMpv"
        private const val EMIT_INTERVAL_MS = 250L
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val initialized = AtomicBoolean(false)
    private var mpv: MPVLib? = null
    private var attachedSurface: Surface? = null
    private var surfaceAttachedToMpv = false
    private var surfaceWidth = 0
    private var surfaceHeight = 0

    @Volatile private var currentGeneration = 0L
    @Volatile private var activeRequest: OpenRequest? = null
    @Volatile private var pendingOpen: OpenRequest? = null
    @Volatile private var fileLoaded = false
    @Volatile private var timeSec = 0.0
    @Volatile private var durationSec: Double? = null
    @Volatile private var bufferedSec: Double? = null
    @Volatile private var paused = true
    @Volatile private var pausedForCache = false
    @Volatile private var coreIdle = false
    @Volatile private var speed: Double? = 1.0
    @Volatile private var eofReached = false
    @Volatile private var lastEmitMs = 0L

    init {
        isOpaque = true
        surfaceTextureListener = this
    }

    private fun ensureMpv(): MPVLib? {
        if (initialized.get()) return mpv
        return try {
            val instance = MPVLib.create(context.applicationContext)
                ?: throw IllegalStateException("MPVLib.create returned null")
            instance.setOptionString("vo", "null")
            instance.setOptionString("gpu-context", "android")
            instance.setOptionString("opengl-es", "yes")
            instance.setOptionString("hwdec", "mediacodec-copy,auto-safe")
            instance.setOptionString("hwdec-codecs", "all")
            instance.setOptionString("keep-open", "yes")
            instance.setOptionString("sub-auto", "no")
            instance.setOptionString("ytdl", "no")
            instance.setOptionString("demuxer-max-bytes", "64MiB")
            instance.setOptionString("demuxer-max-back-bytes", "32MiB")
            instance.setOptionString("ao", "audiotrack,opensles")
            instance.init()
            instance.addObserver(this)
            instance.observeProperty("time-pos", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("duration", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("demuxer-cache-time", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("pause", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
            instance.observeProperty("paused-for-cache", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
            instance.observeProperty("core-idle", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
            instance.observeProperty("eof-reached", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
            instance.observeProperty("speed", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            mpv = instance
            initialized.set(true)
            Log.i(TAG, "libmpv initialized")
            instance
        } catch (err: Throwable) {
            Log.e(TAG, "Failed to initialize libmpv", err)
            emitSnapshot(force = true, error = "Could Not Start Video Player")
            null
        }
    }

    fun open(request: OpenRequest) {
        currentGeneration = request.generation
        activeRequest = request
        fileLoaded = false
        timeSec = request.startSec
        durationSec = null
        bufferedSec = null
        paused = request.paused
        pausedForCache = false
        coreIdle = true
        speed = request.speed
        eofReached = false
        emitSnapshot(force = true)

        val instance = ensureMpv() ?: return
        if (attachedSurface == null) {
            pendingOpen = request
            return
        }
        startLoadedFile(instance, request)
    }

    private fun attachSurfaceIfNeeded(instance: MPVLib) {
        val surface = attachedSurface ?: return
        if (!surfaceAttachedToMpv) {
            instance.attachSurface(surface)
            surfaceAttachedToMpv = true
        }
        if (surfaceWidth > 0 && surfaceHeight > 0) {
            instance.setPropertyString("android-surface-size", "${surfaceWidth}x${surfaceHeight}")
        }
    }

    private fun startLoadedFile(instance: MPVLib, request: OpenRequest) {
        pendingOpen = null
        try {
            attachSurfaceIfNeeded(instance)
            instance.setPropertyString("vo", "gpu")
            instance.setPropertyString("start", request.startSec.toString())
            instance.setPropertyBoolean("pause", request.paused)
            instance.setPropertyDouble("speed", request.speed)
            instance.setPropertyDouble("volume", request.volume)
            instance.setPropertyBoolean("mute", request.muted)
            instance.setPropertyDouble("sub-scale", request.subtitleScale)
            if (request.isAnime) {
                instance.setPropertyString("alang", "jpn,ja,jp,en,eng")
            }
            if (request.subtitleLanguages.isNotBlank()) {
                instance.setPropertyString("slang", request.subtitleLanguages)
            }
            request.audioTrack?.let { instance.setPropertyString("aid", it.toString()) }
            Log.i(TAG, "Opening stream gen=${request.generation} start=${request.startSec}")
            instance.command(arrayOf("loadfile", request.streamUrl, "replace"))
        } catch (err: Throwable) {
            Log.e(TAG, "Failed to open stream", err)
            emitSnapshot(force = true, error = "Could Not Open the Video")
        }
    }

    private fun applyPostLoadOptions(instance: MPVLib, request: OpenRequest) {
        if (request.generation != currentGeneration) return
        try {
            for (subUrl in request.subtitleUrls) {
                instance.command(arrayOf("sub-add", subUrl, "auto"))
            }
            if (request.subtitlesOff || request.subtitleTrack == null) {
                instance.setPropertyString("sid", "no")
            } else {
                instance.setPropertyString("sid", request.subtitleTrack.toString())
            }
            request.audioTrack?.let { instance.setPropertyString("aid", it.toString()) }
            instance.setPropertyDouble("sub-scale", request.subtitleScale)
            instance.setPropertyDouble("speed", speed ?: request.speed)
            instance.setPropertyDouble("volume", request.volume)
            instance.setPropertyBoolean("mute", request.muted)
            instance.setPropertyBoolean("pause", paused)
        } catch (err: Throwable) {
            Log.w(TAG, "Could not apply post-load options", err)
        }
    }

    fun setPaused(isPaused: Boolean) {
        paused = isPaused
        mpv?.let { runCatching { it.setPropertyBoolean("pause", isPaused) } }
        emitSnapshot(force = true)
    }

    fun seek(sec: Double) {
        timeSec = sec.coerceAtLeast(0.0)
        eofReached = false
        mpv?.let {
            runCatching { it.command(arrayOf("seek", timeSec.toString(), "absolute+exact")) }
        }
        emitSnapshot(force = true)
    }

    fun setSpeed(rate: Double) {
        if (!rate.isFinite() || rate <= 0.0) return
        speed = rate
        mpv?.let { runCatching { it.setPropertyDouble("speed", rate) } }
    }

    fun setVolume(volume: Double, muted: Boolean) {
        val clamped = volume.coerceIn(0.0, 100.0)
        mpv?.let {
            runCatching {
                it.setPropertyDouble("volume", clamped)
                it.setPropertyBoolean("mute", muted)
            }
        }
    }

    fun setAudioTrack(trackInFile: Int?) {
        mpv?.let {
            val value = if (trackInFile != null && trackInFile > 0) trackInFile.toString() else "auto"
            runCatching { it.setPropertyString("aid", value) }
        }
    }

    fun setSubtitleTrack(spec: SubtitleTrackSpec) {
        val instance = mpv ?: return
        runCatching {
            when (spec) {
                SubtitleTrackSpec.Off -> instance.setPropertyString("sid", "no")
                is SubtitleTrackSpec.Embedded -> instance.setPropertyString("sid", spec.trackIndex.toString())
                is SubtitleTrackSpec.External -> {
                    instance.command(arrayOf("sub-add", spec.url, "select", spec.label ?: "Subtitle"))
                }
            }
        }
    }

    fun setSubtitleScale(scale: Double) {
        if (!scale.isFinite() || scale <= 0.0) return
        mpv?.let { runCatching { it.setPropertyDouble("sub-scale", scale) } }
    }

    fun stopAndClear() {
        currentGeneration += 1L
        activeRequest = null
        pendingOpen = null
        fileLoaded = false
        eofReached = false
        mpv?.let { runCatching { it.command(arrayOf("stop")) } }
    }

    fun capturePngBase64(): String? {
        val frame: Bitmap = bitmap ?: return null
        return try {
            val out = ByteArrayOutputStream()
            frame.compress(Bitmap.CompressFormat.PNG, 100, out)
            Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        } catch (_: Throwable) {
            null
        }
    }

    fun currentPositionSec(): Double = timeSec
    fun isCurrentlyPlaying(): Boolean = activeRequest != null && !paused && !eofReached

    override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
        surfaceWidth = width
        surfaceHeight = height
        val surface = Surface(texture)
        attachedSurface = surface
        val instance = mpv ?: pendingOpen?.let { ensureMpv() } ?: return
        runCatching {
            attachSurfaceIfNeeded(instance)
            if (activeRequest != null) instance.setPropertyString("vo", "gpu")
        }.onFailure { Log.e(TAG, "attachSurface failed", it) }

        pendingOpen?.let { req ->
            if (req.generation == currentGeneration) startLoadedFile(instance, req)
        }
    }

    override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) {
        surfaceWidth = width
        surfaceHeight = height
        mpv?.let {
            runCatching { it.setPropertyString("android-surface-size", "${width}x${height}") }
        }
    }

    override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
        val surface = attachedSurface
        attachedSurface = null
        surfaceAttachedToMpv = false
        mpv?.let {
            runCatching {
                it.setPropertyString("vo", "null")
                it.detachSurface()
            }.onFailure { err -> Log.w(TAG, "detachSurface error", err) }
        }
        surface?.release()
        return true
    }

    override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit

    override fun event(eventId: Int) {
        when (eventId) {
            MPVLib.MpvEvent.MPV_EVENT_FILE_LOADED -> {
                fileLoaded = true
                val instance = mpv
                val req = activeRequest
                if (instance != null && req != null) {
                    mainHandler.post { applyPostLoadOptions(instance, req) }
                }
                emitSnapshot(force = true)
            }
            MPVLib.MpvEvent.MPV_EVENT_END_FILE -> {
                if (!eofReached && !fileLoaded && activeRequest != null) {
                    Log.e(TAG, "libmpv ended before loading file")
                    emitSnapshot(force = true, error = "Could Not Play This Video")
                } else if (eofReached) {
                    emitSnapshot(force = true)
                }
            }
        }
    }

    override fun eventProperty(property: String) = Unit
    override fun eventProperty(property: String, value: Long) = Unit
    override fun eventProperty(property: String, value: String) = Unit

    override fun eventProperty(property: String, value: Double) {
        when (property) {
            "time-pos" -> timeSec = value
            "duration" -> durationSec = value
            "demuxer-cache-time" -> bufferedSec = value
            "speed" -> speed = value
        }
        emitSnapshot(force = false)
    }

    override fun eventProperty(property: String, value: Boolean) {
        when (property) {
            "pause" -> paused = value
            "paused-for-cache" -> pausedForCache = value
            "core-idle" -> coreIdle = value
            "eof-reached" -> eofReached = value
        }
        emitSnapshot(force = true)
    }

    private fun emitSnapshot(force: Boolean, error: String? = null) {
        val gen = currentGeneration
        if (gen <= 0L) return
        val now = SystemClock.elapsedRealtime()
        if (!force && now - lastEmitMs < EMIT_INTERVAL_MS) return
        lastEmitMs = now
        val isBuffering = pausedForCache || (!fileLoaded && !paused && error == null) || (coreIdle && !paused && !eofReached && error == null)
        val snapshot = PlayerStateSnapshot(
            generation = gen,
            timeSec = timeSec,
            durationSec = durationSec,
            bufferedSec = bufferedSec,
            paused = paused,
            buffering = isBuffering,
            speed = speed,
            eof = eofReached,
            error = error
        )
        mainHandler.post { onState(snapshot) }
    }

    fun release() {
        mainHandler.removeCallbacksAndMessages(null)
        val instance = mpv
        mpv = null
        initialized.set(false)
        val surface = attachedSurface
        attachedSurface = null
        surfaceAttachedToMpv = false
        if (instance != null) {
            runCatching {
                instance.removeObserver(this)
                instance.setPropertyString("vo", "null")
                instance.detachSurface()
                instance.destroy()
            }
        }
        surface?.release()
    }
}
