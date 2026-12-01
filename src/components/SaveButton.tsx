"use client";

import React, { useState } from "react";
import { Heart } from "lucide-react";

interface SaveButtonProps {
  saved: boolean;
  ariaLabel: string;
  onToggle: () => void;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Accessible guest favourite toggle button with subtle heart-pop micro-interaction
 * that automatically respects `prefers-reduced-motion`.
 */
export function SaveButton({
  saved,
  ariaLabel,
  onToggle,
  size = "sm",
  className = "",
}: SaveButtonProps) {
  const [popping, setPopping] = useState(false);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onToggle();
    setPopping(true);
    window.setTimeout(() => setPopping(false), 260);
  };

  const dim = size === "md" ? "h-11 w-11" : "h-9 w-9";
  const iconDim = size === "md" ? "h-5 w-5" : "h-4 w-4";

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={saved}
      aria-label={ariaLabel}
      className={`relative inline-flex items-center justify-center rounded-full border shadow-xs transition-colors active:scale-95 after:content-[''] after:absolute after:-inset-1.5 ${dim} ${
        saved
          ? "bg-[#FFF7E8] border-[#FF6500]/35 text-[#FF6500]"
          : "bg-white/95 border-[#003D2B]/12 text-[#003D2B]/70 hover:text-[#FF6500]"
      } ${className}`}
    >
      <Heart
        className={`${iconDim} transition-transform ${popping ? "heart-pop" : ""} ${
          saved ? "fill-[#FF6500] text-[#FF6500]" : ""
        }`}
        strokeWidth={2.3}
      />
    </button>
  );
}
