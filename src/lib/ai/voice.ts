// ============================================================================
// HT-AI02 Client-Side Multilingual Speech Recognition & Synthesis Adapters
//
// Progressive enhancement built on standard Web Speech API:
// - Single-utterance capture (`continuous = false`), explicit user tap only,
//   bounded listening timeout, zero background listening, zero auto-restart.
// - Accurate BCP-47 language mapping for Malaysia (`en-MY`, `ms-MY`, `zh-CN`)
//   with safe same-language fallbacks and strict mismatch prevention for TTS.
// - Zero raw audio recording, storage, or upload by Hi!Town.
// - Fully injectable window/engine interfaces for deterministic automated tests.
// ============================================================================

import type {
  AiSpeechSynthesisAdapter,
  AiVoiceEndReason,
  AiVoiceErrorCode,
  AiVoiceSearchAdapter,
} from "@/lib/ai/types";
import type { Locale } from "@/types/hitown";

export const DEFAULT_VOICE_LISTEN_TIMEOUT_MS = 12_000;
export const MAX_SPOKEN_REPLY_CHARS = 700;

export interface VoiceLocaleConfig {
  locale: Locale;
  primaryLang: string;
  recognitionFallbacks: readonly string[];
  synthesisPrefixes: readonly string[];
  /** Explicit BCP-47 exclusions (e.g. avoid Cantonese `zh-HK`/`yue` for Mandarin `zh`). */
  excludedSynthesisPrefixes: readonly string[];
}

export const VOICE_LOCALE_CONFIGS: Record<Locale, VoiceLocaleConfig> = {
  en: {
    locale: "en",
    primaryLang: "en-MY",
    recognitionFallbacks: ["en-MY", "en-SG", "en-US", "en-GB"],
    synthesisPrefixes: ["en-my", "en-sg", "en-us", "en-gb", "en-au", "en"],
    excludedSynthesisPrefixes: [],
  },
  bm: {
    locale: "bm",
    primaryLang: "ms-MY",
    recognitionFallbacks: ["ms-MY", "ms"],
    synthesisPrefixes: ["ms-my", "ms"],
    excludedSynthesisPrefixes: [],
  },
  zh: {
    locale: "zh",
    primaryLang: "zh-CN",
    recognitionFallbacks: ["zh-CN", "cmn-Hans-CN", "zh-SG", "zh-TW"],
    synthesisPrefixes: ["zh-cn", "cmn-hans-cn", "zh-sg", "zh-hans", "zh-tw", "cmn-hant-tw", "cmn"],
    excludedSynthesisPrefixes: ["zh-hk", "yue"],
  },
};

export function getSpeechRecognitionLang(locale: Locale): string {
  return VOICE_LOCALE_CONFIGS[locale].primaryLang;
}

export function getSpeechRecognitionFallbacks(locale: Locale): readonly string[] {
  return VOICE_LOCALE_CONFIGS[locale].recognitionFallbacks;
}

/**
 * Maps standard MDN `SpeechRecognitionErrorEvent.error` values into clear,
 * actionable `AiVoiceErrorCode` states for non-technical user guidance.
 */
export function classifySpeechRecognitionError(
  rawError: string | null | undefined
): AiVoiceErrorCode {
  const normalized = typeof rawError === "string" ? rawError.trim().toLowerCase() : "";
  switch (normalized) {
    case "not-allowed":
    case "service-not-allowed":
      return "permission_denied";
    case "audio-capture":
      return "no_microphone";
    case "no-speech":
      return "no_speech";
    case "network":
      return "network";
    case "language-not-supported":
      return "language_not_supported";
    case "aborted":
      return "cancelled";
    case "timeout":
      return "timeout";
    default:
      return "unknown";
  }
}

// ============================================================================
// Injectable Browser Web Speech API Interfaces
// ============================================================================

export interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

export interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

export interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

export interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

export interface SpeechRecognitionWindowLike {
  SpeechRecognition?: SpeechRecognitionConstructorLike;
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
}

export function getSpeechRecognitionConstructor(
  win?: SpeechRecognitionWindowLike | null
): SpeechRecognitionConstructorLike | null {
  const target =
    win !== undefined
      ? win
      : typeof window !== "undefined"
      ? (window as unknown as SpeechRecognitionWindowLike)
      : null;
  if (!target) return null;
  return target.SpeechRecognition ?? target.webkitSpeechRecognition ?? null;
}

/**
 * Extracts combined transcript text from a `SpeechRecognitionEvent.results` list,
 * preserving full Unicode (including Malay and Simplified/Traditional Chinese)
 * without altering user intent.
 */
export function extractRecognitionTranscript(event: SpeechRecognitionResultEventLike): {
  transcript: string;
  isFinal: boolean;
} {
  const parts: string[] = [];
  let allFinal = event.results.length > 0;

  for (let i = 0; i < event.results.length; i += 1) {
    const result = event.results[i];
    if (!result || result.length === 0) continue;
    const alt = result[0];
    const text = typeof alt?.transcript === "string" ? alt.transcript : "";
    if (text) {
      parts.push(text);
    }
    if (!result.isFinal) {
      allFinal = false;
    }
  }

  return {
    transcript: parts.join("").replace(/\s+/g, " ").trim(),
    isFinal: allFinal && parts.length > 0,
  };
}

/**
 * Creates a progressive-enhancement browser SpeechRecognition adapter.
 *
 * Guardrails:
 * - Never activates on creation or mount; only starts on explicit `startListening()`.
 * - Single-utterance mode (`continuous = false`), zero auto-restart, bounded timeout.
 * - Safe against rapid repeated taps via monotonic `sessionId` isolation.
 * - Supports one bounded same-language fallback if the browser reports `language-not-supported`
 *   for a regional tag like `en-MY` (e.g. falling back to `en-SG` / `en-US`).
 */
export function createBrowserSpeechRecognitionAdapter(
  win?: SpeechRecognitionWindowLike | null,
  config?: { defaultTimeoutMs?: number }
): AiVoiceSearchAdapter {
  const Ctor = getSpeechRecognitionConstructor(win);
  const scheduleTimeout =
    win?.setTimeout ??
    (typeof window !== "undefined" ? window.setTimeout.bind(window) : setTimeout);
  const cancelTimeout =
    win?.clearTimeout ??
    (typeof window !== "undefined" ? window.clearTimeout.bind(window) : clearTimeout);
  const defaultTimeoutMs = config?.defaultTimeoutMs ?? DEFAULT_VOICE_LISTEN_TIMEOUT_MS;

  let activeSessionId = 0;
  let activeInstance: SpeechRecognitionInstanceLike | null = null;
  let activeTimer: ReturnType<typeof setTimeout> | null = null;
  let activeOnEnd: ((reason: AiVoiceEndReason) => void) | null = null;
  let endedForSession = false;

  const clearActiveTimer = () => {
    if (activeTimer !== null) {
      cancelTimeout(activeTimer);
      activeTimer = null;
    }
  };

  const detachInstance = (inst: SpeechRecognitionInstanceLike | null) => {
    if (!inst) return;
    inst.onstart = null;
    inst.onresult = null;
    inst.onerror = null;
    inst.onend = null;
  };

  const finishSession = (sessionId: number, reason: AiVoiceEndReason) => {
    if (sessionId !== activeSessionId || endedForSession) return;
    endedForSession = true;
    clearActiveTimer();
    const cb = activeOnEnd;
    activeOnEnd = null;
    detachInstance(activeInstance);
    activeInstance = null;
    cb?.(reason);
  };

  const abortPreviousQuietly = () => {
    activeSessionId += 1;
    clearActiveTimer();
    const prevInst = activeInstance;
    activeInstance = null;
    activeOnEnd = null;
    endedForSession = true;
    if (prevInst) {
      detachInstance(prevInst);
      try {
        prevInst.abort();
      } catch {
        // Ignore browser abort errors when already idle
      }
    }
  };

  return {
    get supported(): boolean {
      return Boolean(Ctor);
    },

    startListening(options) {
      if (!Ctor) {
        options.onError?.("unsupported");
        options.onEnd?.("error");
        return;
      }

      abortPreviousQuietly();
      const sessionId = activeSessionId;
      endedForSession = false;
      activeOnEnd = options.onEnd ?? null;

      const fallbackChain = options.langTag
        ? [options.langTag]
        : [...getSpeechRecognitionFallbacks(options.locale)];
      const timeoutMs =
        typeof options.timeoutMs === "number" && options.timeoutMs > 0
          ? options.timeoutMs
          : defaultTimeoutMs;

      const attemptRecognition = (langIndex: number) => {
        if (sessionId !== activeSessionId || endedForSession) return;
        const langTag = fallbackChain[langIndex] ?? getSpeechRecognitionLang(options.locale);

        let recognition: SpeechRecognitionInstanceLike;
        try {
          recognition = new Ctor();
        } catch {
          options.onError?.("unsupported");
          finishSession(sessionId, "error");
          return;
        }

        activeInstance = recognition;
        recognition.lang = langTag;
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        let sawAnyTranscript = false;
        let sawError = false;
        let retryingFallbackLang = false;

        clearActiveTimer();
        activeTimer = scheduleTimeout(() => {
          if (sessionId !== activeSessionId || endedForSession) return;
          sawError = true;
          detachInstance(recognition);
          try {
            recognition.abort();
          } catch {
            // Ignore abort race
          }
          options.onError?.("timeout");
          finishSession(sessionId, "timeout");
        }, timeoutMs);

        recognition.onstart = () => {
          if (sessionId !== activeSessionId || endedForSession) return;
          options.onStart?.();
        };

        recognition.onresult = (event) => {
          if (sessionId !== activeSessionId || endedForSession) return;
          const extracted = extractRecognitionTranscript(event);
          if (extracted.transcript) {
            sawAnyTranscript = true;
            options.onTranscript({
              transcript: extracted.transcript,
              locale: options.locale,
              bcp47Lang: langTag,
              isFinal: extracted.isFinal,
            });
          }
        };

        recognition.onerror = (event) => {
          if (sessionId !== activeSessionId || endedForSession) return;
          const code = classifySpeechRecognitionError(event?.error);

          // Bounded same-language fallback (e.g., en-MY -> en-SG -> en-US) only on language-not-supported
          if (code === "language_not_supported" && langIndex + 1 < fallbackChain.length) {
            retryingFallbackLang = true;
            detachInstance(recognition);
            try {
              recognition.abort();
            } catch {
              // Ignore
            }
            attemptRecognition(langIndex + 1);
            return;
          }

          sawError = true;
          options.onError?.(code, event?.message);
          finishSession(sessionId, code === "cancelled" ? "cancelled" : "error");
        };

        recognition.onend = () => {
          if (sessionId !== activeSessionId || endedForSession || retryingFallbackLang) return;
          if (!sawError && !sawAnyTranscript) {
            options.onError?.("no_speech");
            finishSession(sessionId, "error");
            return;
          }
          finishSession(sessionId, sawError ? "error" : "completed");
        };

        try {
          recognition.start();
        } catch {
          sawError = true;
          options.onError?.("interrupted");
          finishSession(sessionId, "error");
        }
      };

      attemptRecognition(0);
    },

    stopListening() {
      const inst = activeInstance;
      if (!inst) return;
      clearActiveTimer();
      try {
        inst.stop();
      } catch {
        finishSession(activeSessionId, "completed");
      }
    },

    cancelListening() {
      const sessionId = activeSessionId;
      const inst = activeInstance;
      if (!inst && endedForSession) return;
      clearActiveTimer();
      if (inst) {
        detachInstance(inst);
        try {
          inst.abort();
        } catch {
          // Ignore
        }
      }
      finishSession(sessionId, "cancelled");
    },
  };
}

// ============================================================================
// Concise Natural Spoken Reply Preparation & SpeechSynthesis Adapter
// ============================================================================

/**
 * Prepares concise, natural AI reply prose for spoken playback:
 * - Strips markdown formatting, raw URLs, bullet glyphs, and internal entity IDs
 *   (`m_...`, `out_...`, `itm_...`, `cat_...`).
 * - Never reads raw JSON objects or overly verbose blocks.
 */
export function prepareSpokenReplyText(rawReply: string, maxChars = MAX_SPOKEN_REPLY_CHARS): string {
  if (typeof rawReply !== "string") return "";
  const trimmed = rawReply.trim();
  if (!trimmed) return "";

  // Guard against accidental JSON payload leakage
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    return "";
  }

  let cleaned = trimmed
    // Markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    // Raw URLs
    .replace(/https?:\/\/\S+/gi, "")
    // Internal Hi!Town / Niaga IDs (strip BEFORE removing markdown underscores!)
    .replace(/\b(?:m|out|itm|cat|evt|ht)_[A-Za-z0-9_-]{4,}\b/g, "")
    // Markdown bold/italic/code/headings
    .replace(/[`*_~#>]+/g, "")
    // Clean up empty parenthetical remnants left after stripping IDs
    .replace(/\(\s*,?\s*\)/g, "")
    // Bullet characters at line starts -> natural pause
    .replace(/(?:^|\n)\s*[•\-–—]\s+/g, ". ")
    // Newlines -> natural pause
    .replace(/\n+/g, ". ")
    // Collapse duplicate punctuation/spaces
    .replace(/\.\s*\./g, ".")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length > maxChars) {
    const slice = cleaned.slice(0, maxChars);
    const lastBoundary = Math.max(
      slice.lastIndexOf(". "),
      slice.lastIndexOf("。"),
      slice.lastIndexOf("! "),
      slice.lastIndexOf("? "),
      slice.lastIndexOf("！")
    );
    cleaned = lastBoundary > maxChars * 0.5 ? slice.slice(0, lastBoundary + 1).trim() : slice.trim();
  }

  return cleaned;
}

export interface SpeechSynthesisVoiceLike {
  name: string;
  lang: string;
  default?: boolean;
  localService?: boolean;
}

export interface SpeechSynthesisUtteranceLike {
  text: string;
  lang: string;
  rate: number;
  pitch: number;
  voice: SpeechSynthesisVoiceLike | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
}

export interface SpeechSynthesisLike {
  getVoices: () => SpeechSynthesisVoiceLike[];
  speak: (utterance: SpeechSynthesisUtteranceLike) => void;
  cancel: () => void;
  addEventListener?: (type: "voiceschanged", listener: () => void) => void;
  removeEventListener?: (type: "voiceschanged", listener: () => void) => void;
  onvoiceschanged?: (() => void) | null;
}

export interface SpeechSynthesisWindowLike {
  speechSynthesis?: SpeechSynthesisLike;
  SpeechSynthesisUtterance?: new (text?: string) => SpeechSynthesisUtteranceLike;
}

/**
 * Selects the best matching `SpeechSynthesisVoice` for a Hi!Town locale (`en`, `bm`, `zh`).
 * Strictly returns `null` when no matching language voice is available so we fall back
 * honestly to text-only rather than reading in a mismatched language.
 */
export function selectMatchingSpeechVoice(
  voices: readonly SpeechSynthesisVoiceLike[],
  locale: Locale
): SpeechSynthesisVoiceLike | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const config = VOICE_LOCALE_CONFIGS[locale];

  const normalizedVoices = voices
    .filter((v) => v && typeof v.lang === "string" && v.lang.trim().length > 0)
    .map((voice) => ({
      voice,
      langLower: voice.lang.trim().replace(/_/g, "-").toLowerCase(),
    }))
    .filter(
      ({ langLower }) =>
        !config.excludedSynthesisPrefixes.some(
          (ex) => langLower === ex || langLower.startsWith(`${ex}-`)
        )
    );

  for (const prefix of config.synthesisPrefixes) {
    // Prefer exact tag match before prefix match, and local/default voices when tied
    const exactMatches = normalizedVoices.filter(({ langLower }) => langLower === prefix);
    if (exactMatches.length > 0) {
      const preferred =
        exactMatches.find((m) => m.voice.default) ??
        exactMatches.find((m) => m.voice.localService) ??
        exactMatches[0];
      return preferred.voice;
    }

    const prefixMatches = normalizedVoices.filter(({ langLower }) =>
      langLower.startsWith(`${prefix}-`)
    );
    if (prefixMatches.length > 0) {
      const preferred =
        prefixMatches.find((m) => m.voice.default) ??
        prefixMatches.find((m) => m.voice.localService) ??
        prefixMatches[0];
      return preferred.voice;
    }
  }

  return null;
}

/**
 * Creates a progressive-enhancement browser SpeechSynthesis adapter for on-demand AI reply playback.
 *
 * Guardrails:
 * - Never auto-plays on creation; only speaks when explicitly invoked via `speak()`.
 * - Cancels any prior playback before speaking to prevent overlapping audio.
 * - Falls back honestly to `"no_matching_voice"` when no voice matches the target language.
 * - Handles async `voiceschanged` notifications safely.
 */
export function createBrowserSpeechSynthesisAdapter(
  win?: SpeechSynthesisWindowLike | null
): AiSpeechSynthesisAdapter {
  const target =
    win !== undefined
      ? win
      : typeof window !== "undefined"
      ? (window as unknown as SpeechSynthesisWindowLike)
      : null;
  const synth = target?.speechSynthesis ?? null;
  const UtteranceCtor = target?.SpeechSynthesisUtterance ?? null;

  let playbackEpoch = 0;

  const getVoicesSafe = (): SpeechSynthesisVoiceLike[] => {
    if (!synth) return [];
    try {
      const list = synth.getVoices();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };

  return {
    get supported(): boolean {
      return Boolean(synth && UtteranceCtor);
    },

    hasVoiceForLocale(locale: Locale): boolean {
      if (!synth || !UtteranceCtor) return false;
      return selectMatchingSpeechVoice(getVoicesSafe(), locale) !== null;
    },

    subscribeVoicesChanged(listener: () => void): () => void {
      if (!synth) return () => {};
      if (typeof synth.addEventListener === "function") {
        synth.addEventListener("voiceschanged", listener);
        return () => {
          synth.removeEventListener?.("voiceschanged", listener);
        };
      }
      const prev = synth.onvoiceschanged ?? null;
      synth.onvoiceschanged = () => {
        prev?.();
        listener();
      };
      return () => {
        if (synth.onvoiceschanged !== prev) {
          synth.onvoiceschanged = prev;
        }
      };
    },

    speak(options): boolean {
      if (!synth || !UtteranceCtor) {
        options.onError?.("unsupported");
        return false;
      }

      const spokenText = prepareSpokenReplyText(options.text);
      if (!spokenText) {
        options.onError?.("error");
        return false;
      }

      const matchedVoice = selectMatchingSpeechVoice(getVoicesSafe(), options.locale);
      if (!matchedVoice) {
        options.onError?.("no_matching_voice");
        return false;
      }

      // Prevent overlapping speech cleanly
      playbackEpoch += 1;
      const myEpoch = playbackEpoch;
      try {
        synth.cancel();
      } catch {
        // Ignore cancel race
      }

      const utterance = new UtteranceCtor(spokenText);
      utterance.voice = matchedVoice;
      utterance.lang = matchedVoice.lang || getSpeechRecognitionLang(options.locale);
      utterance.rate = 0.96;
      utterance.pitch = 1;

      utterance.onstart = () => {
        if (myEpoch !== playbackEpoch) return;
        options.onStart?.();
      };

      utterance.onend = () => {
        if (myEpoch !== playbackEpoch) return;
        options.onEnd?.();
      };

      utterance.onerror = (event) => {
        if (myEpoch !== playbackEpoch) return;
        const errName = typeof event?.error === "string" ? event.error.toLowerCase() : "";
        if (errName === "canceled" || errName === "cancelled" || errName === "interrupted") {
          options.onError?.("interrupted");
        } else {
          options.onError?.("error");
        }
      };

      try {
        synth.speak(utterance);
        return true;
      } catch {
        options.onError?.("error");
        return false;
      }
    },

    stop(): void {
      playbackEpoch += 1;
      if (!synth) return;
      try {
        synth.cancel();
      } catch {
        // Ignore cancel errors
      }
    },
  };
}
