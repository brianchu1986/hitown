import type { AiMicrophoneInput, AiVoiceErrorCode } from "@/lib/ai/types";

export const MICROPHONE_START_TIMEOUT_MS = 35_000;
export const MICROPHONE_TEST_DURATION_MS = 6_000;
const SAMPLE_INTERVAL_MS = 50;
const SOUND_RMS = 0.012;

export interface MicrophoneLevel {
  rms: number;
  level: number;
  hasSound: boolean;
}

export function measureMicrophoneLevel(samples: Float32Array, previousLevel = 0): MicrophoneLevel {
  let energy = 0;
  for (const sample of samples) energy += sample * sample;
  const rms = samples.length ? Math.sqrt(energy / samples.length) : 0;
  // An input floor avoids showing idle device noise as speech. Scale is relative, not calibrated dB.
  const target = Math.min(1, Math.max(0, (rms - 0.005) * 6));
  const blend = target > previousLevel ? 0.6 : 0.3;
  const level = previousLevel + (target - previousLevel) * blend;
  return { rms, level: level < 0.005 ? 0 : level, hasSound: rms >= SOUND_RMS };
}

export function classifyMicrophoneError(error: unknown): AiVoiceErrorCode {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "permission_denied";
  if (name === "NotSupportedError") return "unsupported";
  if (name === "InvalidStateError") return "capture_busy";
  if (name === "AbortError") return "cancelled";
  return "no_microphone";
}

interface MicrophoneBrowser {
  navigator?: { mediaDevices?: Pick<MediaDevices, "getUserMedia" | "enumerateDevices"> };
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  requestAnimationFrame?: typeof requestAnimationFrame;
  cancelAnimationFrame?: typeof cancelAnimationFrame;
}

export interface MicrophoneCapture {
  track: MediaStreamTrack;
  stop: () => void;
}

interface MicrophoneCaptureOptions {
  signal: AbortSignal;
  deviceId?: string;
  onLevel?: (level: MicrophoneLevel) => void;
  onDevices?: (devices: AiMicrophoneInput[]) => void;
  onMeterUnavailable?: () => void;
  onTrackEnded?: () => void;
}

export interface MicrophoneLevelAdapter {
  readonly supported: boolean;
  start: (options: MicrophoneCaptureOptions) => Promise<MicrophoneCapture>;
}

export function createBrowserMicrophoneLevelAdapter(
  target: MicrophoneBrowser | null = typeof window === "undefined" ? null : window,
): MicrophoneLevelAdapter {
  const media = target?.navigator?.mediaDevices;
  const Audio = target?.AudioContext ?? target?.webkitAudioContext;
  let busy = false;

  return {
    supported: Boolean(media?.getUserMedia && Audio && target?.requestAnimationFrame && target.cancelAnimationFrame),
    async start(options) {
      if (!this.supported || !media || !Audio || !target) {
        throw new DOMException("Microphone metering unavailable", "NotSupportedError");
      }
      options.signal.throwIfAborted();
      if (busy) throw new DOMException("Microphone request already active", "InvalidStateError");
      busy = true;

      let pending = true;
      let stopped = false;
      let stream: MediaStream | undefined;
      let context: AudioContext | undefined;
      let source: MediaStreamAudioSourceNode | undefined;
      let analyser: AnalyserNode | undefined;
      let starterTrack: MediaStreamTrack | undefined;
      let frame: number | undefined;
      const cancelFrame = target.cancelAnimationFrame!.bind(target);
      const scheduleFrame = target.requestAnimationFrame!.bind(target);

      const onTrackEnded = () => {
        stop();
        options.onTrackEnded?.();
      };
      const stop = () => {
        if (stopped) return;
        stopped = true;
        options.signal.removeEventListener("abort", stop);
        if (frame !== undefined) cancelFrame(frame);
        starterTrack?.removeEventListener("ended", onTrackEnded);
        stream?.getTracks().forEach((track) => track.stop());
        source?.disconnect();
        analyser?.disconnect();
        if (context && context.state !== "closed") void context.close().catch(() => {});
        // getUserMedia has no portable cancellation API. Keep the slot until a late grant is disposed.
        if (!pending) busy = false;
      };

      try {
        options.signal.addEventListener("abort", stop, { once: true });
        // Open and resume synchronously on the caller's explicit gesture when possible.
        try {
          context = new Audio();
          if (context.state === "suspended") void context.resume().catch(() => {});
        } catch {
          options.onMeterUnavailable?.();
        }
        options.signal.throwIfAborted();
        stream = await media.getUserMedia({
          audio: options.deviceId ? { deviceId: { exact: options.deviceId } } : true,
          video: false,
        });
        pending = false;
        if (stopped || options.signal.aborted) {
          stream.getTracks().forEach((track) => track.stop());
          busy = false;
          throw new DOMException("Microphone request cancelled", "AbortError");
        }

        starterTrack = stream.getAudioTracks().find((track) => track.readyState === "live");
        if (!starterTrack) throw new DOMException("No live audio track", "NotReadableError");
        starterTrack.addEventListener("ended", onTrackEnded, { once: true });

        if (context) {
          try {
            source = context.createMediaStreamSource(stream);
            analyser = context.createAnalyser();
            analyser.fftSize = 1024;
            source.connect(analyser);
            // An AnalyserNode works without an output. No node is connected to speakers.
            const samples = new Float32Array(analyser.fftSize);
            let previousLevel = 0;
            let sampledAt = -SAMPLE_INTERVAL_MS;
            let frameStartedAt: number | null = null;
            const sample = (now: number) => {
              if (stopped) return;
              frameStartedAt ??= now;
              if (context?.state === "running" && now - sampledAt >= SAMPLE_INTERVAL_MS) {
                analyser!.getFloatTimeDomainData(samples);
                const result = measureMicrophoneLevel(samples, previousLevel);
                previousLevel = result.level;
                sampledAt = now;
                options.onLevel?.(result);
              } else if (sampledAt < 0 && now - frameStartedAt >= 1_500) {
                options.onMeterUnavailable?.();
                return;
              }
              if (!stopped) frame = scheduleFrame(sample);
            };
            frame = scheduleFrame(sample);
          } catch {
            options.onMeterUnavailable?.();
          }
        }

        if (options.onDevices && media.enumerateDevices) {
          void media.enumerateDevices().then((devices) => {
            if (stopped) return;
            options.onDevices!(devices.filter((device) => device.kind === "audioinput" && device.deviceId !== "default" && device.deviceId)
              .map(({ deviceId, label }) => ({ deviceId, label })));
          }).catch(() => {});
        }
        return { track: starterTrack, stop };
      } catch (error) {
        pending = false;
        if (stopped) busy = false;
        else stop();
        throw error;
      }
    },
  };
}

export function startMicrophoneTest(adapter: MicrophoneLevelAdapter, options: {
  deviceId?: string;
  onReady: () => void;
  onLevel: (level: MicrophoneLevel) => void;
  onDevices?: (devices: AiMicrophoneInput[]) => void;
  onEnd: (result: { heardSound: boolean; error?: AiVoiceErrorCode }) => void;
}): () => void {
  const controller = new AbortController();
  let heardSound = false;
  let ended = false;
  let timer: ReturnType<typeof setTimeout>;
  const finish = (error?: AiVoiceErrorCode, notify = true) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    controller.abort();
    if (notify) options.onEnd({ heardSound, error });
  };

  timer = setTimeout(() => finish("microphone_timeout"), MICROPHONE_START_TIMEOUT_MS);
  void adapter.start({
    signal: controller.signal,
    deviceId: options.deviceId,
    onDevices: options.onDevices,
    onLevel: (sample) => {
      heardSound ||= sample.hasSound;
      options.onLevel(sample);
    },
    onTrackEnded: () => finish("no_microphone"),
    onMeterUnavailable: () => finish("meter_unavailable"),
  }).then((capture) => {
    if (ended) {
      capture.stop();
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => finish(), MICROPHONE_TEST_DURATION_MS);
    options.onReady();
  }, (error: unknown) => finish(classifyMicrophoneError(error)));

  return () => finish(undefined, false);
}
