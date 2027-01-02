package com.yotsubaclover.android

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

object YotsubaWebView {
    @SuppressLint("SetJavaScriptEnabled")
    fun configure(
        context: Context,
        webView: WebView,
        getAllowedOrigin: () -> String?,
        onBridgeObject: Any
    ) {
        webView.setBackgroundColor(Color.TRANSPARENT)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
            loadWithOverviewMode = true
            useWideViewPort = true
        }

        val cookies = CookieManager.getInstance()
        cookies.setAcceptCookie(true)
        cookies.setAcceptThirdPartyCookies(webView, false)

        webView.addJavascriptInterface(onBridgeObject, "YotsubaAndroid")

        val hasDocumentStart = WebViewFeature.isFeatureSupported(
            WebViewFeature.DOCUMENT_START_SCRIPT
        )
        if (hasDocumentStart) {
            WebViewCompat.addDocumentStartJavaScript(
                webView,
                BridgeProtocol.INJECTED_BRIDGE_JS,
                setOf("*")
            )
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (!hasDocumentStart) {
                    view?.evaluateJavascript(BridgeProtocol.INJECTED_BRIDGE_JS, null)
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                view?.evaluateJavascript(BridgeProtocol.INJECTED_BRIDGE_JS, null)
                CookieManager.getInstance().flush()
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val urlStr = uri.toString()
                if (ServerOrigin.isOriginAllowed(urlStr, getAllowedOrigin())) {
                    return false
                }
                val scheme = uri.scheme?.lowercase()
                if (scheme == "http" || scheme == "https") {
                    openExternal(context, uri)
                }
                return true
            }
        }
    }

    private fun openExternal(context: Context, uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        } catch (_: Exception) {
            // No handler installed on device
        }
    }
}
