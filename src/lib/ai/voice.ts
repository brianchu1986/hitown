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
  AiVoicePhase,
  AiVoiceRecognitionOptions,
  AiVoiceSearchAdapter,
} from "@/lib/ai/types";
import {
  classifyMicrophoneError,
  createBrowserMicrophoneLevelAdapter,
  MICROPHONE_START_TIMEOUT_MS,
  type MicrophoneCapture,
  type MicrophoneLevelAdapter,
} from "@/lib/ai/microphone";
import type { Locale } from "@/types/hitown";

export const DEFAULT_VOICE_LISTEN_TIMEOUT_MS = 18_000;
const DEFAULT_FINALIZATION_TIMEOUT_MS = 3_000;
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
      return "permission_denied";
    case "service-not-allowed":
      return "recognition_unavailable";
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
  onaudiostart?: (() => void) | null;
  onaudioend?: (() => void) | null;
  onsoundstart?: (() => void) | null;
  onsoundend?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: (track?: MediaStreamTrack) => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructorLike = new () => SpeechRecognitionInstanceLike;

export interface SpeechRecognitionWindowLike {
  navigator?: {
    userAgent?: string;
    userAgentData?: { brands?: readonly { brand: string; version: string }[] };
  };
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
 * No portable feature probe can safely distinguish browsers that ignore start(track).
 * Use the shipped Google Chrome version for the shared-track path and native input elsewhere.
 */
export function supportsChromeRecognitionTrack(navigator?: SpeechRecognitionWindowLike["navigator"]): boolean {
  const userAgent = navigator?.userAgent ?? "";
  if (/iPhone|iPad|iPod|CriOS|Edg|OPR|SamsungBrowser/i.test(userAgent)) return false;
  const brands = navigator?.userAgentData?.brands;
  if (brands?.length) {
    const chrome = brands.find((entry) => entry.brand === "Google Chrome");
    return Boolean(chrome && parseInt(chrome.version, 10) >= 135);
  }
  const version = /(?:^|\s)(?:Headless)?Chrome\/(\d+)/.exec(userAgent)?.[1];
  return Boolean(version && Number(version) >= 135);
}

interface RecognitionSession {
  controller: AbortController;
  recognition?: SpeechRecognitionInstanceLike;
  capture?: MicrophoneCapture;
  timer?: ReturnType<typeof setTimeout>;
  options: AiVoiceRecognitionOptions;
  langTag: string;
  phase: AiVoicePhase;
  audioStarted: boolean;
  audioEnded: boolean;
  sawSound: boolean;
  sawSpeech: boolean;
  sawTranscript: boolean;
  sawFinal: boolean;
  finalizing: boolean;
}

function missingTranscriptError(session: RecognitionSession): AiVoiceErrorCode {
  if (session.sawSpeech) return "no_transcript";
  if (session.sawSound) return "sound_without_speech";
  return session.audioStarted ? "no_sound" : "no_speech";
}

export function createBrowserSpeechRecognitionAdapter(
  win?: SpeechRecognitionWindowLike | null,
  config?: {
    defaultTimeoutMs?: number;
    initializationTimeoutMs?: number;
    finalizationTimeoutMs?: number;
    microphone?: MicrophoneLevelAdapter;
    trackInputSupported?: boolean;
  },
): AiVoiceSearchAdapter {
  const target = win === undefined
    ? (typeof window === "undefined" ? null : window as unknown as SpeechRecognitionWindowLike)
    : win;
  const Ctor = getSpeechRecognitionConstructor(target);
  const schedule = target?.setTimeout?.bind(target) ?? setTimeout;
  const unschedule = target?.clearTimeout?.bind(target) ?? clearTimeout;
  const microphone = config?.microphone ?? (win === undefined ? createBrowserMicrophoneLevelAdapter() : null);
  const supportsTrackInput = Boolean(microphone?.supported &&
    (config?.trackInputSupported ?? supportsChromeRecognitionTrack(target?.navigator)));
  let active: RecognitionSession | null = null;

  const clearTimer = (session: RecognitionSession) => {
    if (session.timer !== undefined) unschedule(session.timer);
    session.timer = undefined;
  };
  const setTimer = (session: RecognitionSession, delay: number, callback: () => void) => {
    clearTimer(session);
    const timer = schedule(() => {
      if (active !== session || session.timer !== timer) return;
      session.timer = undefined;
      callback();
    }, delay);
    session.timer = timer;
  };
  const phase = (session: RecognitionSession, next: AiVoicePhase) => {
    if (active !== session || session.phase === next) return;
    session.phase = next;
    session.options.onPhase?.(next);
  };
  const releaseCapture = (session: RecognitionSession) => {
    const capture = session.capture;
    session.capture = undefined;
    capture?.stop();
  };
  const finish = (session: RecognitionSession, reason: AiVoiceEndReason, error?: AiVoiceErrorCode, abort = true) => {
    if (active !== session) return;
    active = null;
    clearTimer(session);
    const engine = session.recognition;
    if (engine) {
      engine.onstart = engine.onaudiostart = engine.onaudioend = engine.onsoundstart = engine.onsoundend =
        engine.onspeechstart = engine.onspeechend = engine.onend = null;
      engine.onresult = null;
      engine.onerror = null;
      if (abort) {
        try { engine.abort(); } catch { /* Already ended. */ }
      }
    }
    session.controller.abort();
    releaseCapture(session);
    if (error) session.options.onError?.(error);
    session.options.onEnd?.(reason);
  };
  const finishWithTranscript = (session: RecognitionSession, deadline = false, abort = true) => {
    if (session.sawTranscript) finish(session, "completed", undefined, abort);
    else finish(session, deadline ? "timeout" : "error",
      deadline && !session.sawSpeech && !session.sawSound ? "timeout" : missingTranscriptError(session), abort);
  };
  const finalize = (session: RecognitionSession) => {
    if (active !== session || session.finalizing) return;
    session.finalizing = true;
    phase(session, "processing");
    setTimer(session, config?.finalizationTimeoutMs ?? DEFAULT_FINALIZATION_TIMEOUT_MS,
      () => finishWithTranscript(session, true));
  };
  const stop = (session: RecognitionSession) => {
    if (!session.recognition || !session.audioStarted) {
      finish(session, "cancelled");
      return;
    }
    finalize(session);
    try {
      session.recognition.stop();
    } catch {
      finishWithTranscript(session);
    } finally {
      // Give the engine its stop request before closing the shared track.
      releaseCapture(session);
    }
  };
  const beginAudio = (session: RecognitionSession) => {
    if (active !== session || session.finalizing || session.audioEnded || session.audioStarted) return;
    session.audioStarted = true;
    phase(session, session.sawSound ? "sound" : "listening");
    const configured = config?.defaultTimeoutMs ?? DEFAULT_VOICE_LISTEN_TIMEOUT_MS;
    const timeout = Math.max(1_000, Math.min(30_000, session.options.timeoutMs || configured));
    setTimer(session, timeout, () => {
      if (session.sawTranscript || session.sawSpeech) stop(session);
      else finish(session, "timeout", missingTranscriptError(session));
    });
  };
  const bindEngine = (session: RecognitionSession) => {
    if (active !== session || !Ctor) return;
    try {
      const engine = new Ctor();
      session.recognition = engine;
      engine.lang = session.langTag;
      engine.continuous = false;
      engine.interimResults = true;
      engine.maxAlternatives = 1;
      engine.onstart = () => {
        if (active === session && !session.finalizing) session.options.onStart?.();
      };
      engine.onaudiostart = () => beginAudio(session);
      engine.onaudioend = () => {
        if (active !== session || session.audioEnded) return;
        session.audioEnded = true;
        releaseCapture(session);
        finalize(session);
      };
      engine.onsoundstart = () => {
        if (active !== session || session.finalizing || session.audioEnded) return;
        session.sawSound = true;
        beginAudio(session);
        if (session.phase !== "speech") phase(session, "sound");
      };
      engine.onsoundend = () => {
        if (active === session && !session.finalizing && !session.audioEnded && session.phase === "sound") {
          phase(session, "listening");
        }
      };
      engine.onspeechstart = () => {
        if (active !== session || session.finalizing || session.audioEnded) return;
        session.sawSpeech = true;
        session.sawSound = true;
        beginAudio(session);
        phase(session, "speech");
      };
      engine.onspeechend = () => {
        if (active === session && !session.finalizing && !session.audioEnded && session.sawSpeech) {
          phase(session, "processing");
        }
      };
      engine.onresult = (event) => {
        if (active !== session || session.sawFinal) return;
        const result = extractRecognitionTranscript(event);
        if (!result.transcript) return;
        session.sawTranscript = true;
        session.sawSpeech = true;
        beginAudio(session);
        session.sawFinal = result.isFinal;
        session.options.onTranscript({ ...result, locale: session.options.locale, bcp47Lang: session.langTag });
        if (result.isFinal) finalize(session);
      };
      engine.onerror = (event) => {
        if (active !== session) return;
        if (session.sawFinal) {
          finish(session, "completed");
          return;
        }
        const code = classifySpeechRecognitionError(event.error);
        const failure = code === "no_speech" ? missingTranscriptError(session) : code;
        finish(session, code === "cancelled" ? "cancelled" : "error", failure);
      };
      engine.onend = () => finishWithTranscript(session, false, false);

      if (session.capture) engine.start(session.capture.track);
      else engine.start();
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      const code: AiVoiceErrorCode = name === "NotAllowedError" ? "permission_denied"
        : name === "NotSupportedError" || name === "TypeError" ? "recognition_unavailable" : "interrupted";
      finish(session, "error", code);
    }
  };

  return {
    supported: Boolean(Ctor),
    supportsTrackInput,
    startListening(options) {
      if (active) return;
      if (!Ctor) {
        options.onError?.("unsupported");
        options.onEnd?.("error");
        return;
      }
      const session: RecognitionSession = {
        controller: new AbortController(), options, phase: "connecting",
        langTag: options.langTag ?? getSpeechRecognitionLang(options.locale),
        audioStarted: false, audioEnded: false, sawSound: false, sawSpeech: false,
        sawTranscript: false, sawFinal: false, finalizing: false,
      };
      active = session;
      options.onPhase?.("connecting");
      setTimer(session, config?.initializationTimeoutMs ?? MICROPHONE_START_TIMEOUT_MS,
        () => finish(session, "timeout", "microphone_timeout"));

      if (!supportsTrackInput || !microphone) {
        bindEngine(session);
        return;
      }

      void microphone.start({
        signal: session.controller.signal,
        deviceId: options.deviceId,
        onDevices: options.onDevices,
        onMeterUnavailable: options.onMeterUnavailable,
        onLevel: ({ level, hasSound }) => {
          if (active !== session || session.finalizing || session.audioEnded) return;
          session.sawSound ||= hasSound;
          options.onLevel?.(level);
          if (session.audioStarted && hasSound && session.phase === "listening") phase(session, "sound");
        },
        onTrackEnded: () => finish(session, "error", "no_microphone"),
      }).then((capture) => {
        if (active !== session) {
          capture.stop();
          return;
        }
        session.capture = capture;
        phase(session, "microphone_ready");
        bindEngine(session);
      }, (error: unknown) => finish(session, "error", classifyMicrophoneError(error)));
    },
    stopListening() {
      if (active) stop(active);
    },
    cancelListening() {
      if (active) finish(active, "cancelled");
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
