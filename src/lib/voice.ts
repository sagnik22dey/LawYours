import { translateSpeechToEnglish } from "./tauri";

export interface VoiceLanguageOption {
  code: string;
  label: string;
  shortLabel: string;
}

export const VOICE_LANGUAGES: VoiceLanguageOption[] = [
  { code: "en-IN", label: "English (India · Primary)", shortLabel: "EN" },
  { code: "bn-IN", label: "Bengali (বাংলা → English)", shortLabel: "BN→EN" },
  { code: "hi-IN", label: "Hindi (हिन्दी → English)", shortLabel: "HI→EN" },
  { code: "mr-IN", label: "Marathi (मराठी → English)", shortLabel: "MR→EN" },
  { code: "ta-IN", label: "Tamil (தமிழ் → English)", shortLabel: "TA→EN" },
  { code: "te-IN", label: "Telugu (తెలుగు → English)", shortLabel: "TE→EN" },
  { code: "gu-IN", label: "Gujarati (ગુજરાતી → English)", shortLabel: "GU→EN" },
  { code: "kn-IN", label: "Kannada (ಕನ್ನಡ → English)", shortLabel: "KN→EN" },
  { code: "ml-IN", label: "Malayalam (മലയാളം → English)", shortLabel: "ML→EN" },
  { code: "pa-IN", label: "Punjabi (ਪੰਜਾਬੀ → English)", shortLabel: "PA→EN" },
  { code: "or-IN", label: "Odia (ଓଡ଼ିଆ → English)", shortLabel: "OR→EN" },
];

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface AndroidVoiceBridge {
  isAvailable?: () => boolean;
  startListening: (langTag: string) => void;
  stopListening: () => void;
}

export interface VoiceCaptureCallbacks {
  langCode: string;
  onInterim?: (text: string) => void;
  onFinal: (englishText: string, originalText: string, translated: boolean) => void;
  onError: (msg: string) => void;
  onStateChange: (listening: boolean, translating?: boolean) => void;
}

export interface VoiceSessionHandle {
  stop: () => void;
}

/**
 * Starts speech-to-text capture via Android native SpeechRecognizer or Desktop Web Speech API and translates regional Indian languages to English.
 */
export function startHybridVoiceCapture(callbacks: VoiceCaptureCallbacks): VoiceSessionHandle | null {
  const win = window as unknown as {
    LawYoursAndroidVoice?: AndroidVoiceBridge;
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };

  const langMeta = VOICE_LANGUAGES.find((l) => l.code === callbacks.langCode) ?? VOICE_LANGUAGES[0];

  async function finalizeTranscript(rawTranscript: string) {
    const clean = rawTranscript.trim();
    if (!clean) {
      callbacks.onStateChange(false, false);
      return;
    }
    if (callbacks.langCode === "en-IN") {
      callbacks.onFinal(clean, clean, false);
      callbacks.onStateChange(false, false);
      return;
    }
    callbacks.onStateChange(false, true);
    try {
      const res = await translateSpeechToEnglish(clean, langMeta.label);
      callbacks.onFinal(res.english_text, res.original_text, res.translated);
    } catch (err) {
      callbacks.onFinal(clean, clean, false);
      callbacks.onError(`Captured raw speech; translation unavailable: ${String(err)}`);
    } finally {
      callbacks.onStateChange(false, false);
    }
  }

  if (win.LawYoursAndroidVoice && win.LawYoursAndroidVoice.isAvailable?.()) {
    let cleanedUp = false;
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string; isFinal?: boolean; error?: string }>).detail;
      if (!detail) {
        return;
      }
      if (!detail.isFinal) {
        if (detail.text && callbacks.onInterim) {
          callbacks.onInterim(detail.text);
        }
        return;
      }
      if (!cleanedUp) {
        cleanedUp = true;
        window.removeEventListener("lawyours-voice-result", handler);
      }
      if (detail.error) {
        callbacks.onStateChange(false, false);
        callbacks.onError(detail.error);
        return;
      }
      void finalizeTranscript(detail.text || "");
    };

    window.addEventListener("lawyours-voice-result", handler);
    callbacks.onStateChange(true, false);
    win.LawYoursAndroidVoice.startListening(callbacks.langCode);

    return {
      stop: () => {
        win.LawYoursAndroidVoice?.stopListening();
        setTimeout(() => {
          if (!cleanedUp) {
            cleanedUp = true;
            window.removeEventListener("lawyours-voice-result", handler);
            callbacks.onStateChange(false, false);
          }
        }, 1200);
      },
    };
  }

  const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  if (!SpeechRec) {
    callbacks.onError(
      "Voice input is unavailable in this WebView build. Type your instruction or use your device keyboard microphone.",
    );
    return null;
  }

  const rec = new SpeechRec();
  rec.continuous = false;
  rec.interimResults = true;
  rec.lang = callbacks.langCode;

  let latestTranscript = "";
  let settled = false;

  rec.onresult = (event) => {
    const parts: string[] = [];
    for (let i = 0; i < event.results.length; i += 1) {
      const seg = event.results[i]?.[0]?.transcript;
      if (seg) {
        parts.push(seg);
      }
    }
    latestTranscript = parts.join(" ").trim();
    if (latestTranscript && callbacks.onInterim) {
      callbacks.onInterim(latestTranscript);
    }
  };

  rec.onerror = (ev) => {
    if (settled) {
      return;
    }
    settled = true;
    callbacks.onStateChange(false, false);
    callbacks.onError(`Voice capture error: ${ev.error || "microphone unavailable"}`);
  };

  rec.onend = () => {
    if (settled) {
      return;
    }
    settled = true;
    void finalizeTranscript(latestTranscript);
  };

  callbacks.onStateChange(true, false);
  rec.start();

  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        callbacks.onStateChange(false, false);
      }
    },
  };
}
