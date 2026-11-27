package com.lawyours.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

/**
 * Main Android activity configuring light ivory edge-to-edge chrome, safe insets, OAuth redirect forwarding, and native SpeechRecognizer voice bridge.
 */
class MainActivity : TauriActivity() {
  private var activeWebView: WebView? = null
  private var pendingOAuthUrl: String? = null
  private var speechRecognizer: SpeechRecognizer? = null
  private var pendingVoiceLang: String? = null

  companion object {
    private const val REQ_RECORD_AUDIO = 4101
    private const val REQ_SPEECH_INTENT = 4102
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.light(Color.parseColor("#F9F7F2"), Color.parseColor("#F9F7F2")),
      navigationBarStyle = SystemBarStyle.light(Color.parseColor("#F9F7F2"), Color.parseColor("#F9F7F2"))
    )
    super.onCreate(savedInstanceState)
    window.decorView.setBackgroundColor(Color.parseColor("#F9F7F2"))
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = true
      isAppearanceLightNavigationBars = true
    }
    val contentView = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(contentView) { view, windowInsets ->
      val insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
      view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
      windowInsets
    }
    captureOAuthIntent(intent)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    activeWebView = webView
    webView.addJavascriptInterface(LawYoursVoiceBridge(), "LawYoursAndroidVoice")
    pendingOAuthUrl?.let { url ->
      pendingOAuthUrl = null
      dispatchOAuthUrl(url)
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    captureOAuthIntent(intent)
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == REQ_RECORD_AUDIO) {
      val lang = pendingVoiceLang ?: "en-IN"
      pendingVoiceLang = null
      if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
        startNativeSpeechInternal(lang)
      } else {
        dispatchVoiceEvent("", true, "Microphone permission denied. Enable Microphone access in Android Settings.")
      }
    }
  }

  @Deprecated("Deprecated in Java")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == REQ_SPEECH_INTENT) {
      if (resultCode == Activity.RESULT_OK) {
        val matches = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
        val spoken = matches?.firstOrNull()?.trim() ?: ""
        dispatchVoiceEvent(spoken, true, null)
      } else {
        dispatchVoiceEvent("", true, "Voice capture cancelled.")
      }
    }
  }

  override fun onDestroy() {
    speechRecognizer?.destroy()
    speechRecognizer = null
    super.onDestroy()
  }

  private fun captureOAuthIntent(intent: Intent?) {
    val data = intent?.data ?: return
    val scheme = data.scheme ?: return
    if (scheme == "com.lawyours.app" || scheme.startsWith("com.googleusercontent.apps.")) {
      val url = data.toString()
      if (activeWebView != null) {
        dispatchOAuthUrl(url)
      } else {
        pendingOAuthUrl = url
      }
    }
  }

  private fun dispatchOAuthUrl(url: String) {
    val wv = activeWebView ?: return
    val quoted = JSONObject.quote(url)
    wv.post {
      wv.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('lawyours-oauth-callback',{detail:$quoted}))",
        null
      )
    }
  }

  private fun dispatchVoiceEvent(text: String, isFinal: Boolean, error: String?) {
    val wv = activeWebView ?: return
    val payload = JSONObject().apply {
      put("text", text)
      put("isFinal", isFinal)
      if (error != null) {
        put("error", error)
      }
    }.toString()
    wv.post {
      wv.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('lawyours-voice-result',{detail:$payload}))",
        null
      )
    }
  }

  private fun startNativeSpeechInternal(langTag: String) {
    runOnUiThread {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        pendingVoiceLang = langTag
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_RECORD_AUDIO)
        return@runOnUiThread
      }

      val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, langTag)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, langTag)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      }

      if (!SpeechRecognizer.isRecognitionAvailable(this)) {
        try {
          startActivityForResult(recIntent, REQ_SPEECH_INTENT)
        } catch (e: Exception) {
          dispatchVoiceEvent("", true, "Android speech recognition service is unavailable on this device.")
        }
        return@runOnUiThread
      }

      try {
        speechRecognizer?.destroy()
        val sr = SpeechRecognizer.createSpeechRecognizer(this)
        sr.setRecognitionListener(object : RecognitionListener {
          override fun onReadyForSpeech(params: Bundle?) {}
          override fun onBeginningOfSpeech() {}
          override fun onRmsChanged(rmsdB: Float) {}
          override fun onBufferReceived(buffer: ByteArray?) {}
          override fun onEndOfSpeech() {}
          override fun onError(error: Int) {
            val msg = when (error) {
              SpeechRecognizer.ERROR_AUDIO -> "Audio recording error."
              SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission required."
              SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Network error during speech recognition."
              SpeechRecognizer.ERROR_NO_MATCH -> "No speech detected. Please speak clearly."
              SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Listening timed out. Tap Voice Input to try again."
              else -> "Speech recognition stopped (code $error)."
            }
            dispatchVoiceEvent("", true, msg)
          }

          override fun onResults(results: Bundle?) {
            val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            val spoken = matches?.firstOrNull()?.trim() ?: ""
            dispatchVoiceEvent(spoken, true, null)
          }

          override fun onPartialResults(partialResults: Bundle?) {
            val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            val partial = matches?.firstOrNull()?.trim() ?: ""
            if (partial.isNotEmpty()) {
              dispatchVoiceEvent(partial, false, null)
            }
          }

          override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        speechRecognizer = sr
        sr.startListening(recIntent)
      } catch (e: Exception) {
        try {
          startActivityForResult(recIntent, REQ_SPEECH_INTENT)
        } catch (inner: Exception) {
          dispatchVoiceEvent("", true, "Failed starting voice recognizer: ${inner.message}")
        }
      }
    }
  }

  private fun stopNativeSpeechInternal() {
    runOnUiThread {
      try {
        speechRecognizer?.stopListening()
      } catch (_: Exception) {
      }
    }
  }

  /**
   * JavaScript interface bridging WebView speech capture triggers to Android SpeechRecognizer.
   */
  inner class LawYoursVoiceBridge {
    @JavascriptInterface
    fun isAvailable(): Boolean {
      return true
    }

    @JavascriptInterface
    fun startListening(langTag: String) {
      startNativeSpeechInternal(langTag.ifBlank { "en-IN" })
    }

    @JavascriptInterface
    fun stopListening() {
      stopNativeSpeechInternal()
    }
  }
}
