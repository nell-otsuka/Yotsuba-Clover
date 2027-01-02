package com.yotsubaclover.android

import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    companion object {
        private const val PREFS_NAME = "yotsuba_prefs"
        private const val KEY_SERVER_ORIGIN = "server_origin"
        private const val ACTION_PIP_TOGGLE = "com.yotsubaclover.android.PIP_TOGGLE"
    }

    private lateinit var root: FrameLayout
    private lateinit var stage: FrameLayout
    private lateinit var mpvView: MpvPlayerView
    private lateinit var webView: WebView
    private lateinit var serverPicker: ServerPickerView
    private lateinit var mediaSession: MediaSessionHelper

    private var allowedOrigin: String? = null
    private var lastViewportRect = ViewportRect(0.0, 0.0, 0.0, 0.0, 1.0, false)
    private var isFullscreen = false
    private var isInPip = false
    private var pipReceiverRegistered = false

    private val pipActionReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == ACTION_PIP_TOGGLE) {
                togglePlayFromSystem()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.decorView.setBackgroundColor(Color.parseColor("#08080b"))
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        allowedOrigin = prefs.getString(KEY_SERVER_ORIGIN, null)?.let {
            ServerOrigin.parseServerOrigin(it).getOrNull()
        }

        root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#08080b")) }
        stage = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#08080b")) }
        mpvView = MpvPlayerView(this) { snapshot ->
            mediaSession.updateState(mpvView.isCurrentlyPlaying(), snapshot.timeSec)
            emitJsEvent(BridgeProtocol.encodeStateEvent(snapshot))
            updateAutoPipParams()
        }.apply {
            visibility = View.GONE
        }
        webView = WebView(this)
        serverPicker = ServerPickerView(this, allowedOrigin ?: "http://127.0.0.1:5175") { origin ->
            saveAndLoadOrigin(origin)
        }

        stage.addView(mpvView, FrameLayout.LayoutParams(1, 1, Gravity.TOP or Gravity.START))
        stage.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        stage.addView(
            serverPicker,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        root.addView(
            stage,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            if (isFullscreen || isInPip) {
                view.setPadding(0, 0, 0, 0)
            } else {
                val bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            }
            stage.post { applyViewportLayout() }
            insets
        }
        setContentView(root)

        mediaSession = MediaSessionHelper(
            this,
            onPlayRequested = {
                mpvView.setPaused(false)
                emitJsEvent(BridgeProtocol.encodeViewerPauseEvent(false, mpvView.currentPositionSec()))
            },
            onPauseRequested = {
                mpvView.setPaused(true)
                emitJsEvent(BridgeProtocol.encodeViewerPauseEvent(true, mpvView.currentPositionSec()))
            }
        )

        YotsubaWebView.configure(
            context = this,
            webView = webView,
            getAllowedOrigin = { allowedOrigin },
            onBridgeObject = JsBridge()
        )

        ContextCompat.registerReceiver(
            this,
            pipActionReceiver,
            IntentFilter(ACTION_PIP_TOGGLE),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        pipReceiverRegistered = true

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    isFullscreen -> applyFullscreen(false)
                    serverPicker.visibility == View.VISIBLE && allowedOrigin != null -> {
                        hideKeyboard()
                        serverPicker.visibility = View.GONE
                    }
                    webView.canGoBack() -> webView.goBack()
                    else -> finish()
                }
            }
        })

        val initial = allowedOrigin
        if (initial != null) {
            serverPicker.visibility = View.GONE
            webView.loadUrl(initial)
        } else {
            serverPicker.visibility = View.VISIBLE
        }
    }

    private fun hideKeyboard() {
        currentFocus?.clearFocus()
        getSystemService(InputMethodManager::class.java)
            ?.hideSoftInputFromWindow(root.windowToken, 0)
    }

    private fun saveAndLoadOrigin(origin: String) {
        allowedOrigin = origin
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_ORIGIN, origin)
            .apply()
        hideKeyboard()
        serverPicker.visibility = View.GONE
        webView.loadUrl(origin)
    }

    private fun showServerPicker() {
        mpvView.stopAndClear()
        lastViewportRect = ViewportRect(0.0, 0.0, 0.0, 0.0, 1.0, false)
        applyViewportLayout()
        applyFullscreen(false)
        serverPicker.setCurrentUrl(allowedOrigin ?: "http://127.0.0.1:5175")
        serverPicker.visibility = View.VISIBLE
    }

    private fun applyViewportLayout() {
        val fillParent = isFullscreen || isInPip
        val bounds = ViewportLayout.computePixelBounds(
            rect = lastViewportRect,
            density = resources.displayMetrics.density,
            containerWidth = stage.width,
            containerHeight = stage.height,
            fillParent = fillParent
        )
        if (!bounds.visible) {
            mpvView.visibility = View.GONE
            return
        }
        val params = (mpvView.layoutParams as FrameLayout.LayoutParams).apply {
            width = bounds.width
            height = bounds.height
            leftMargin = bounds.left
            topMargin = bounds.top
            gravity = Gravity.TOP or Gravity.START
        }
        mpvView.layoutParams = params
        mpvView.visibility = View.VISIBLE
    }

    private fun applyFullscreen(enable: Boolean) {
        isFullscreen = enable
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        if (enable) {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            controller.show(WindowInsetsCompat.Type.systemBars())
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        ViewCompat.requestApplyInsets(root)
        stage.post { applyViewportLayout() }
        emitJsEvent(BridgeProtocol.encodeFullscreenEvent(enable))
    }

    private fun buildPipParams(): PictureInPictureParams {
        val iconRes = if (mpvView.isCurrentlyPlaying()) {
            android.R.drawable.ic_media_pause
        } else {
            android.R.drawable.ic_media_play
        }
        val label = if (mpvView.isCurrentlyPlaying()) "Pause" else "Play"
        val intent = Intent(ACTION_PIP_TOGGLE).setPackage(packageName)
        val pending = PendingIntent.getBroadcast(
            this,
            1,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val action = RemoteAction(Icon.createWithResource(this, iconRes), label, label, pending)
        val builder = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
            .setActions(listOf(action))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(mpvView.isCurrentlyPlaying())
        }
        return builder.build()
    }

    private fun updateAutoPipParams() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching { setPictureInPictureParams(buildPipParams()) }
        }
    }

    private fun enterPipNow() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching { enterPictureInPictureMode(buildPipParams()) }
        }
    }

    private fun togglePlayFromSystem() {
        val nextPaused = mpvView.isCurrentlyPlaying()
        mpvView.setPaused(nextPaused)
        mediaSession.updateState(!nextPaused, mpvView.currentPositionSec())
        emitJsEvent(BridgeProtocol.encodeViewerPauseEvent(nextPaused, mpvView.currentPositionSec()))
        updateAutoPipParams()
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && mpvView.isCurrentlyPlaying()) {
            enterPipNow()
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        isInPip = isInPictureInPictureMode
        webView.visibility = if (isInPictureInPictureMode) View.GONE else View.VISIBLE
        ViewCompat.requestApplyInsets(root)
        stage.post { applyViewportLayout() }
        emitJsEvent(BridgeProtocol.encodePipEvent(isInPictureInPictureMode))
    }

    private fun emitJsEvent(jsonPayload: String) {
        val quoted = JSONObject.quote(jsonPayload)
        runOnUiThread {
            webView.evaluateJavascript("window.__yotsubaNativeEvent && window.__yotsubaNativeEvent($quoted);", null)
        }
    }

    private fun resolveJs(id: Int, value: String?) {
        val arg = if (value == null) "null" else JSONObject.quote(value)
        runOnUiThread {
            webView.evaluateJavascript("window.__yotsubaResolve && window.__yotsubaResolve($id, $arg);", null)
        }
    }

    private inner class JsBridge {
        @JavascriptInterface
        fun open(json: String) {
            val req = BridgeProtocol.parseOpenRequest(json) ?: return
            if (!ServerOrigin.isStreamUrlAllowed(req.streamUrl, allowedOrigin)) return
            val safeSubs = req.subtitleUrls.filter { ServerOrigin.isStreamUrlAllowed(it, allowedOrigin) }
            val safeReq = req.copy(subtitleUrls = safeSubs)
            runOnUiThread {
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                mpvView.open(safeReq)
                applyViewportLayout()
            }
        }

        @JavascriptInterface
        fun setPaused(paused: Boolean) {
            runOnUiThread {
                mpvView.setPaused(paused)
                mediaSession.updateState(!paused, mpvView.currentPositionSec())
                updateAutoPipParams()
            }
        }

        @JavascriptInterface
        fun seek(sec: Double) {
            runOnUiThread { mpvView.seek(sec) }
        }

        @JavascriptInterface
        fun setSpeed(rate: Double) {
            runOnUiThread { mpvView.setSpeed(rate) }
        }

        @JavascriptInterface
        fun setVolume(json: String) {
            val obj = runCatching { JSONObject(json) }.getOrNull() ?: return
            val volume = obj.optDouble("volume", 100.0)
            val muted = obj.optBoolean("muted", false)
            runOnUiThread { mpvView.setVolume(volume, muted) }
        }

        @JavascriptInterface
        fun setAudioTrack(trackInFile: Int) {
            runOnUiThread { mpvView.setAudioTrack(trackInFile.takeIf { it > 0 }) }
        }

        @JavascriptInterface
        fun setSubtitleTrack(json: String) {
            val spec = BridgeProtocol.parseSubtitleTrack(json)
            if (spec is SubtitleTrackSpec.External &&
                !ServerOrigin.isStreamUrlAllowed(spec.url, allowedOrigin)
            ) {
                return
            }
            runOnUiThread { mpvView.setSubtitleTrack(spec) }
        }

        @JavascriptInterface
        fun setSubtitleScale(scale: Double) {
            runOnUiThread { mpvView.setSubtitleScale(scale) }
        }

        @JavascriptInterface
        fun setViewportRect(json: String) {
            val rect = BridgeProtocol.parseViewportRect(json) ?: return
            runOnUiThread {
                lastViewportRect = rect
                applyViewportLayout()
            }
        }

        @JavascriptInterface
        fun setFullscreen(enable: Boolean) {
            runOnUiThread { applyFullscreen(enable) }
        }

        @JavascriptInterface
        fun enterPip() {
            runOnUiThread { enterPipNow() }
        }

        @JavascriptInterface
        fun captureFrame(callbackId: Int) {
            runOnUiThread {
                val base64 = mpvView.capturePngBase64()
                resolveJs(callbackId, base64)
            }
        }

        @JavascriptInterface
        fun openServerPicker() {
            runOnUiThread { showServerPicker() }
        }

        @JavascriptInterface
        fun close() {
            runOnUiThread {
                mpvView.stopAndClear()
                mediaSession.updateState(false, 0.0)
                if (!isFullscreen) window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                updateAutoPipParams()
            }
        }
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onStop() {
        if (!isInPip && mpvView.isCurrentlyPlaying()) {
            mpvView.setPaused(true)
            emitJsEvent(BridgeProtocol.encodeViewerPauseEvent(true, mpvView.currentPositionSec()))
        }
        super.onStop()
    }

    override fun onDestroy() {
        if (pipReceiverRegistered) {
            runCatching { unregisterReceiver(pipActionReceiver) }
            pipReceiverRegistered = false
        }
        serverPicker.shutdown()
        mediaSession.release()
        mpvView.release()
        webView.destroy()
        super.onDestroy()
    }
}
