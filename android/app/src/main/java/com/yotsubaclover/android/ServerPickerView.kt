package com.yotsubaclover.android

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class ServerPickerView(
    context: Context,
    initialUrl: String,
    private val onConnected: (String) -> Unit
) : FrameLayout(context) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val executor = Executors.newSingleThreadExecutor()
    private val urlInput: EditText
    private val connectBtn: Button
    private val statusText: TextView

    init {
        setBackgroundColor(Color.parseColor("#08080b"))
        isClickable = true
        isFocusable = true

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            val pad = dp(28)
            setPadding(pad, pad, pad, pad)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#121218"))
                cornerRadius = dp(20).toFloat()
                setStroke(dp(1), Color.parseColor("#26ffffff"))
            }
        }

        val title = TextView(context).apply {
            text = "Yotsuba Clover"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setTypeface(typeface, Typeface.BOLD)
            setPadding(0, 0, 0, dp(20))
        }

        val label = TextView(context).apply {
            text = "SERVER ADDRESS"
            setTextColor(Color.parseColor("#a1a1aa"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setTypeface(typeface, Typeface.BOLD)
            letterSpacing = 0.06f
            setPadding(0, 0, 0, dp(8))
        }

        urlInput = EditText(context).apply {
            setText(initialUrl)
            hint = "http://127.0.0.1:5175"
            setHintTextColor(Color.parseColor("#52525b"))
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Typeface.MONOSPACE
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_GO
            isSingleLine = true
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#73000000"))
                cornerRadius = dp(12).toFloat()
                setStroke(dp(1), Color.parseColor("#24ffffff"))
            }
        }

        connectBtn = Button(context).apply {
            text = "Connect"
            isAllCaps = false
            setTextColor(Color.parseColor("#09090b"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(typeface, Typeface.BOLD)
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = dp(12).toFloat()
            }
        }

        statusText = TextView(context).apply {
            setTextColor(Color.parseColor("#a1a1aa"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            setPadding(0, dp(12), 0, 0)
        }

        val hintText = TextView(context).apply {
            text = "Enter the address of your Yotsuba Clover server."
            setTextColor(Color.parseColor("#71717a"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            setPadding(0, dp(18), 0, 0)
        }

        card.addView(title)
        card.addView(label)
        card.addView(
            urlInput,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        )
        card.addView(
            connectBtn,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(46)
            ).apply { topMargin = dp(14) }
        )
        card.addView(statusText)
        card.addView(hintText)

        addView(
            card,
            LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
                gravity = Gravity.CENTER
                leftMargin = dp(24)
                rightMargin = dp(24)
            }
        )

        connectBtn.setOnClickListener { attemptConnect(urlInput.text.toString(), false) }
        urlInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                attemptConnect(urlInput.text.toString(), false)
                true
            } else {
                false
            }
        }
    }

    fun setCurrentUrl(url: String) {
        urlInput.setText(url)
        statusText.text = ""
        connectBtn.isEnabled = true
    }

    fun attemptConnect(rawUrl: String, silent: Boolean) {
        val parsed = ServerOrigin.parseServerOrigin(rawUrl)
        val origin = parsed.getOrElse { err ->
            if (!silent) showError(err.message ?: "This is not an address")
            return
        }
        connectBtn.isEnabled = false
        statusText.setTextColor(Color.parseColor("#a1a1aa"))
        statusText.text = "Connecting to $origin..."
        executor.execute {
            val resolved = probeServer(origin)
            mainHandler.post {
                connectBtn.isEnabled = true
                if (resolved != null) {
                    statusText.text = ""
                    visibility = View.GONE
                    onConnected(resolved)
                } else if (silent) {
                    statusText.text = ""
                } else {
                    showError("$origin does not answer. Is the server on?")
                }
            }
        }
    }

    private fun probeServer(origin: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$origin/api/health").openConnection() as HttpURLConnection).apply {
                connectTimeout = 3500
                readTimeout = 3500
                requestMethod = "GET"
                instanceFollowRedirects = true
            }
            if (conn.responseCode in 200..299) {
                ServerOrigin.parseServerOrigin(conn.url.toString()).getOrNull() ?: origin
            } else {
                null
            }
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun showError(message: String) {
        statusText.setTextColor(Color.parseColor("#fca5a5"))
        statusText.text = message
    }

    fun shutdown() {
        executor.shutdownNow()
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }
}
