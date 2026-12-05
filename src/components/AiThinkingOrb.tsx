"use client";

import React, { useEffect, useState } from "react";
import { ThinkingOrb } from "thinking-orbs";

interface AiThinkingOrbProps {
  label?: string;
}

/**
 * Lightweight wrapper around MIT-licensed `thinking-orbs` (Libraries.dev).
 * Mounted strictly while an AI response is actively pending so zero canvas
 * animation loops run while idle or hidden, and paused automatically under
 * `prefers-reduced-motion: reduce`.
 */
export function AiThinkingOrb({ label }: AiThinkingOrbProps) {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);

  return (
    <span
      data-testid="ask-hitown-ai-thinking-orb"
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center"
    >
      <ThinkingOrb
        state="searching"
        size={20}
        theme="light"
        color="#FF6500"
        paused={reducedMotion}
        aria-label={label || "Searching"}
      />
    </span>
  );
}
