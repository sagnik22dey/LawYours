package com.lawyours.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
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
  private var currentVoiceLang: String = "en-IN"
  private var voiceIntent: Intent? = null
  private var voiceActive = false
  private var voiceStopping = false
  private var lastSoundAt = 0L
  private var silenceWatchdog: Runnable? = null
  private var lastPartialText: String = ""
  private val accumulatedSpeech = StringBuilder()
  private val mainHandler = Handler(Looper.getMainLooper())

  companion object {
    private const val REQ_RECORD_AUDIO = 4101
    private const val REQ_SPEECH_INTENT = 4102
    private const val SILENCE_LIMIT_MS = 8000L
    private const val RESTART_DELAY_MS = 400L
    private const val STOP_GRACE_MS = 900L
    private const val RMS_SOUND_THRESHOLD = 0.5f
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
    webView.addJavascriptInterface(BrowserBridge(), "LawYoursAndroidBrowser")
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
        dispatchVoiceEvent("", true, "Microphone permission denied. Enable Microphone access in Android Settings.", true)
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
        dispatchVoiceEvent(spoken, true, null, true)
      } else {
        dispatchVoiceEvent("", true, "Voice capture cancelled.", true)
      }
    }
  }

  override fun onDestroy() {
    voiceActive = false
    voiceStopping = true
    stopSilenceWatchdog()
    mainHandler.removeCallbacksAndMessages(null)
    try {
      speechRecognizer?.cancel()
      speechRecognizer?.destroy()
    } catch (_: Exception) {
    }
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

  private fun dispatchVoiceEvent(text: String, isFinal: Boolean, error: String?, done: Boolean = false) {
    val wv = activeWebView ?: return
    val payload = JSONObject().apply {
      put("text", text)
      put("isFinal", isFinal)
      if (error != null) {
        put("error", error)
      }
      if (done) {
        put("done", true)
      }
    }.toString()
    wv.post {
      wv.evaluateJavascript(
        "window.dispatchEvent(new CustomEvent('lawyours-voice-result',{detail:$payload}))",
        null
      )
    }
  }

  private val recognitionListener = object : RecognitionListener {
    override fun onReadyForSpeech(params: Bundle?) {}

    override fun onBeginningOfSpeech() {
      lastSoundAt = System.currentTimeMillis()
    }

    override fun onRmsChanged(rmsdB: Float) {
      if (rmsdB > RMS_SOUND_THRESHOLD) {
        lastSoundAt = System.currentTimeMillis()
      }
    }

    override fun onBufferReceived(buffer: ByteArray?) {}

    override fun onEndOfSpeech() {}

    override fun onError(error: Int) {
      if (!voiceActive && !voiceStopping) {
        return
      }
      when (error) {
        SpeechRecognizer.ERROR_NO_MATCH,
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> handleNoSpeech()

        SpeechRecognizer.ERROR_CLIENT,
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> restartListening()

        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
          finishVoiceSession("Microphone permission required. Enable Microphone access in Android Settings.")

        SpeechRecognizer.ERROR_NETWORK,
        SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
          finishVoiceSession("Network error during speech recognition.")

        SpeechRecognizer.ERROR_AUDIO ->
          finishVoiceSession("Audio recording error.")

        else -> finishVoiceSession("Speech recognition stopped (code $error).")
      }
    }

    override fun onResults(results: Bundle?) {
      val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
      val spoken = matches?.firstOrNull()?.trim() ?: ""
      lastPartialText = ""
      if (spoken.isNotEmpty()) {
        if (accumulatedSpeech.isNotEmpty()) {
          accumulatedSpeech.append(' ')
        }
        accumulatedSpeech.append(spoken)
        dispatchVoiceEvent(spoken, true, null)
      }
      if (voiceStopping) {
        dispatchDone()
        return
      }
      if (!voiceActive) {
        return
      }
      if (spoken.isEmpty()) {
        handleNoSpeech()
      } else {
        restartListening()
      }
    }

    override fun onPartialResults(partialResults: Bundle?) {
      val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
      val partial = matches?.firstOrNull()?.trim() ?: ""
      if (partial.isNotEmpty()) {
        lastPartialText = partial
        lastSoundAt = System.currentTimeMillis()
        dispatchVoiceEvent(partial, false, null)
      }
    }

    override fun onEvent(eventType: Int, params: Bundle?) {}
  }

  private fun startSilenceWatchdog() {
    stopSilenceWatchdog()
    val watchdog = object : Runnable {
      override fun run() {
        if (!voiceActive || voiceStopping) {
          return
        }
        val idle = System.currentTimeMillis() - lastSoundAt
        if (idle >= SILENCE_LIMIT_MS) {
          finishVoiceSession(
            if (accumulatedSpeech.isEmpty() && lastPartialText.isEmpty()) {
              "No speech detected. Move closer to the microphone and try again."
            } else {
              null
            }
          )
        } else {
          mainHandler.postDelayed(this, 700L)
        }
      }
    }
    silenceWatchdog = watchdog
    mainHandler.postDelayed(watchdog, 700L)
  }

  private fun stopSilenceWatchdog() {
    silenceWatchdog?.let { mainHandler.removeCallbacks(it) }
    silenceWatchdog = null
  }

  private fun handleNoSpeech() {
    if (!voiceActive || voiceStopping) {
      return
    }
    if (System.currentTimeMillis() - lastSoundAt >= SILENCE_LIMIT_MS) {
      finishVoiceSession(
        if (accumulatedSpeech.isEmpty() && lastPartialText.isEmpty()) {
          "No speech detected. Move closer to the microphone and try again."
        } else {
          null
        }
      )
      return
    }
    restartListening()
  }

  private fun restartListening() {
    if (!voiceActive || voiceStopping) {
      return
    }
    val intent = voiceIntent ?: return
    mainHandler.postDelayed({
      if (!voiceActive || voiceStopping) {
        return@postDelayed
      }
      val sr = speechRecognizer ?: return@postDelayed
      try {
        sr.cancel()
      } catch (_: Exception) {
      }
      mainHandler.postDelayed({
        if (!voiceActive || voiceStopping) {
          return@postDelayed
        }
        try {
          sr.startListening(intent)
        } catch (_: Exception) {
          finishVoiceSession("Voice capture failed to restart. Tap the mic to try again.")
        }
      }, 150L)
    }, RESTART_DELAY_MS)
  }

  private fun dispatchDone() {
    voiceActive = false
    voiceStopping = false
    stopSilenceWatchdog()
    dispatchVoiceEvent("", true, null, true)
  }

  private fun finishVoiceSession(errorMsg: String?) {
    if (!voiceActive && !voiceStopping) {
      return
    }
    voiceActive = false
    voiceStopping = false
    stopSilenceWatchdog()
    try {
      speechRecognizer?.stopListening()
    } catch (_: Exception) {
    }
    val pending = lastPartialText.trim()
    if (pending.isNotEmpty() && !accumulatedSpeech.toString().contains(pending)) {
      dispatchVoiceEvent(pending, true, null)
    }
    lastPartialText = ""
    if (accumulatedSpeech.isEmpty() && pending.isEmpty() && errorMsg != null) {
      dispatchVoiceEvent("", true, errorMsg)
    }
    dispatchVoiceEvent("", true, null, true)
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
      voiceIntent = recIntent

      if (!SpeechRecognizer.isRecognitionAvailable(this)) {
        try {
          startActivityForResult(recIntent, REQ_SPEECH_INTENT)
        } catch (e: Exception) {
          dispatchVoiceEvent("", true, "Android speech recognition service is unavailable on this device.", true)
        }
        return@runOnUiThread
      }

      val hadSession = voiceActive || speechRecognizer != null
      voiceActive = false
      voiceStopping = false
      stopSilenceWatchdog()
      try {
        speechRecognizer?.cancel()
      } catch (_: Exception) {
      }
      try {
        speechRecognizer?.destroy()
      } catch (_: Exception) {
      }
      speechRecognizer = null
      accumulatedSpeech.setLength(0)
      lastPartialText = ""

      mainHandler.postDelayed({
        if (isFinishing || isDestroyed) {
          return@postDelayed
        }
        try {
          val sr = SpeechRecognizer.createSpeechRecognizer(this)
          sr.setRecognitionListener(recognitionListener)
          speechRecognizer = sr
          voiceActive = true
          lastSoundAt = System.currentTimeMillis()
          startSilenceWatchdog()
          sr.startListening(recIntent)
        } catch (e: Exception) {
          voiceActive = false
          try {
            startActivityForResult(recIntent, REQ_SPEECH_INTENT)
          } catch (inner: Exception) {
            dispatchVoiceEvent("", true, "Failed starting voice recognizer: ${inner.message}", true)
          }
        }
      }, if (hadSession) 400L else 0L)
    }
  }

  private fun stopNativeSpeechInternal() {
    runOnUiThread {
      if (!voiceActive && !voiceStopping) {
        return@runOnUiThread
      }
      voiceStopping = true
      voiceActive = false
      stopSilenceWatchdog()
      try {
        speechRecognizer?.stopListening()
      } catch (_: Exception) {
      }
      mainHandler.postDelayed({
        if (voiceStopping) {
          dispatchDone()
        }
      }, STOP_GRACE_MS)
    }
  }

  /**
   * JavaScript interface opening URLs in the device's external browser (OAuth flows must not run in the app WebView).
   */
  inner class BrowserBridge {
    @JavascriptInterface
    fun openUrl(url: String) {
      runOnUiThread {
        try {
          startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
        }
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
      currentVoiceLang = langTag.ifBlank { "en-IN" }
      startNativeSpeechInternal(currentVoiceLang)
    }

    @JavascriptInterface
    fun stopListening() {
      stopNativeSpeechInternal()
    }
  }
}
