package de.sachkunde.nrw

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var container: FrameLayout
    private lateinit var webView: WebView
    private var pendingBackupJson: String? = null

    private val createBackupLauncher = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/json"),
    ) { uri ->
        val content = pendingBackupJson
        pendingBackupJson = null
        if (uri == null || content == null) {
            notifyBackupSaved(false, "cancelled")
            return@registerForActivityResult
        }
        try {
            contentResolver.openOutputStream(uri)?.use { out ->
                out.write(content.toByteArray(Charsets.UTF_8))
                out.flush()
            } ?: throw IllegalStateException("Could not open file for writing.")
            notifyBackupSaved(true, "saved")
        } catch (err: Exception) {
            notifyBackupSaved(false, err.message ?: "Save failed")
        }
    }

    private val openBackupLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) {
            return@registerForActivityResult
        }
        try {
            val text = contentResolver.openInputStream(uri)?.use { input ->
                val bytes = input.readBytes()
                if (bytes.size > 5 * 1024 * 1024) {
                    throw IllegalStateException("Backup file is too large.")
                }
                String(bytes, Charsets.UTF_8)
            } ?: throw IllegalStateException("Could not read selected file.")
            val quoted = JSONObject.quote(text)
            webView.evaluateJavascript(
                "window.__onAndroidBackupLoaded && window.__onAndroidBackupLoaded($quoted);",
                null,
            )
        } catch (err: Exception) {
            val quotedErr = JSONObject.quote(err.message ?: "Load failed")
            webView.evaluateJavascript(
                "window.__onAndroidBackupError && window.__onAndroidBackupError($quotedErr);",
                null,
            )
        }
    }

    private fun notifyBackupSaved(ok: Boolean, msg: String) {
        val quoted = JSONObject.quote(msg)
        webView.evaluateJavascript(
            "window.__onAndroidBackupSaved && window.__onAndroidBackupSaved($ok, $quoted);",
            null,
        )
    }

    private inner class ThemeBridge {
        @JavascriptInterface
        fun setDark(isDark: Boolean) {
            runOnUiThread {
                applySystemBarTheme(isDark)
            }
        }
    }

    private inner class BackupBridge {
        @JavascriptInterface
        fun saveToFile(filename: String, jsonContent: String) {
            runOnUiThread {
                pendingBackupJson = jsonContent
                val safeName = if (filename.isBlank()) "sachkunde-nrw-backup.json" else filename
                createBackupLauncher.launch(safeName)
            }
        }

        @JavascriptInterface
        fun loadFromFile() {
            runOnUiThread {
                openBackupLauncher.launch(arrayOf("application/json", "text/plain", "*/*"))
            }
        }
    }

    private fun applySystemBarTheme(isDark: Boolean) {
        if (isDark) {
            val darkBar = Color.parseColor("#0F172A")
            enableEdgeToEdge(
                statusBarStyle = SystemBarStyle.dark(darkBar),
                navigationBarStyle = SystemBarStyle.dark(darkBar),
            )
            container.setBackgroundColor(darkBar)
            webView.setBackgroundColor(Color.parseColor("#0B1120"))
        } else {
            enableEdgeToEdge(
                statusBarStyle = SystemBarStyle.light(Color.WHITE, Color.WHITE),
                navigationBarStyle = SystemBarStyle.light(Color.WHITE, Color.WHITE),
            )
            container.setBackgroundColor(Color.WHITE)
            webView.setBackgroundColor(Color.parseColor("#F6F8FA"))
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(Color.WHITE, Color.WHITE),
            navigationBarStyle = SystemBarStyle.light(Color.WHITE, Color.WHITE),
        )

        container = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
            setBackgroundColor(Color.parseColor("#F6F8FA"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            overScrollMode = WebView.OVER_SCROLL_NEVER

            addJavascriptInterface(ThemeBridge(), "AndroidTheme")
            addJavascriptInterface(BackupBridge(), "AndroidBackup")
            webChromeClient = WebChromeClient()

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    return assetLoader.shouldInterceptRequest(request.url)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val host = request.url.host ?: return true
                    if (host == WebViewAssetLoader.DEFAULT_DOMAIN) {
                        return false
                    }
                    val allowedExternalHosts = setOf(
                        "recht.nrw.de",
                        "www.tieraerztekammer-nordrhein.de",
                        "www.tieraerztekammer-wl.de",
                        "erayinanc.github.io",
                    )
                    if (request.url.scheme == "https" && host in allowedExternalHosts) {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, request.url))
                        } catch (_err: Exception) {
                            // No browser available
                        }
                    }
                    return true
                }
            }
        }

        container.addView(webView)
        setContentView(container)

        ViewCompat.setOnApplyWindowInsetsListener(container) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    webView.evaluateJavascript(
                        "(function(){ return window.__handleAndroidBack ? window.__handleAndroidBack() : false; })()",
                    ) { result ->
                        if (result != "true") {
                            isEnabled = false
                            onBackPressedDispatcher.onBackPressed()
                            isEnabled = true
                        }
                    }
                }
            },
        )

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl("https://${WebViewAssetLoader.DEFAULT_DOMAIN}/assets/www/index.html")
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }
}
