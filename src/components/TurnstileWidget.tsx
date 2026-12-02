"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  getTurnstileSiteKey,
  TURNSTILE_SCRIPT_URL,
  type TurnstileAuthAction,
} from "@/lib/turnstile";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "compact" | "flexible";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "timeout-callback"?: () => void;
          "error-callback"?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

export type TurnstileWidgetStatus =
  | "idle"
  | "loading"
  | "ready"
  | "verified"
  | "expired"
  | "error";

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src^="${TURNSTILE_SCRIPT_URL}"]`
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Turnstile script load failed")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error("Turnstile script load failed"));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

interface TurnstileWidgetProps {
  action: TurnstileAuthAction;
  /** Increment after every submission attempt so single-use Turnstile tokens reset cleanly */
  resetKey: number;
  onToken: (token: string | null) => void;
  onStatusChange?: (status: TurnstileWidgetStatus) => void;
  expiredMessage?: string;
  errorMessage?: string;
  retryLabel?: string;
}

/**
 * Lazy-loaded explicit Cloudflare Turnstile CAPTCHA widget for Hi!Town Auth & Guest Cloud Sync.
 * Renders nothing and loads zero scripts when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is unset at build time.
 * Tokens are strictly single-use: callers MUST increment `resetKey` after every Supabase Auth call
 * and NEVER re-verify a token already consumed by Supabase Auth.
 */
export function TurnstileWidget({
  action,
  resetKey,
  onToken,
  onStatusChange,
  expiredMessage,
  errorMessage,
  retryLabel,
}: TurnstileWidgetProps) {
  const siteKey = getTurnstileSiteKey();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  const onStatusRef = useRef(onStatusChange);
  onTokenRef.current = onToken;
  onStatusRef.current = onStatusChange;

  const [status, setStatus] = useState<TurnstileWidgetStatus>("idle");
  const [manualReloadNonce, setManualReloadNonce] = useState(0);

  const updateStatus = (next: TurnstileWidgetStatus) => {
    setStatus(next);
    onStatusRef.current?.(next);
  };

  useEffect(() => {
    if (!siteKey) return;
    let active = true;
    updateStatus("loading");

    loadTurnstileScript()
      .then(() => {
        if (!active || !containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
          widgetIdRef.current = null;
        }
        let resolvedDuringRender = false;
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: "light",
          size: "flexible",
          callback: (token: string) => {
            resolvedDuringRender = true;
            onTokenRef.current(token);
            updateStatus("verified");
          },
          "expired-callback": () => {
            resolvedDuringRender = true;
            onTokenRef.current(null);
            updateStatus("expired");
          },
          "timeout-callback": () => {
            resolvedDuringRender = true;
            onTokenRef.current(null);
            updateStatus("expired");
          },
          "error-callback": () => {
            resolvedDuringRender = true;
            onTokenRef.current(null);
            updateStatus("error");
          },
        });
        if (!resolvedDuringRender) {
          updateStatus("ready");
        }
      })
      .catch(() => {
        if (active) {
          onTokenRef.current(null);
          updateStatus("error");
        }
      });

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, action, manualReloadNonce]);

  useEffect(() => {
    if (!siteKey || resetKey === 0) return;
    onTokenRef.current(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        updateStatus("ready");
      } catch {
        updateStatus("error");
      }
    }
  }, [siteKey, resetKey]);

  const handleManualRetry = () => {
    onTokenRef.current(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        updateStatus("ready");
        return;
      } catch {}
    }
    setManualReloadNonce((n) => n + 1);
  };

  if (!siteKey) return null;

  return (
    <div className="pt-1 space-y-1.5">
      <div ref={containerRef} className="min-h-[65px] w-full overflow-hidden rounded-xl" />
      {status === "expired" && (
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-amber-800">
          <span>{expiredMessage || "Verification expired. Please verify again."}</span>
          <button
            type="button"
            onClick={handleManualRetry}
            className="shrink-0 underline font-extrabold text-[#FF6500]"
          >
            {retryLabel || "Retry"}
          </button>
        </div>
      )}
      {status === "error" && (
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-red-700">
          <span>
            {errorMessage || "Security verification could not load. Please retry."}
          </span>
          <button
            type="button"
            onClick={handleManualRetry}
            className="shrink-0 underline font-extrabold text-[#003D2B]"
          >
            {retryLabel || "Retry"}
          </button>
        </div>
      )}
    </div>
  );
}
