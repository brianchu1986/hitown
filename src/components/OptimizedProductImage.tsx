"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ImageOff, Store } from "lucide-react";
import {
  advanceImageCandidateIndex,
  buildDetailImageCandidates,
  buildListingImageCandidates,
  isRenderableImageUrl,
} from "@/lib/product-images";

interface ProductImageProps {
  /**
   * - `"listing"`: strictly uses `image_url` (never `detail_image_url`) for fast browsing.
   * - `"detail"`: uses `detail_image_url` -> `image_url` -> neutral branded placeholder.
   */
  variant: "listing" | "detail";
  imageUrl?: string | null;
  detailImageUrl?: string | null;
  alt: string;
  width?: number;
  height?: number;
  loading?: "lazy" | "eager";
  className?: string;
  imgClassName?: string;
  showLoadingIndicator?: boolean;
  compactPlaceholder?: boolean;
  placeholderLabel?: string;
  loadingLabel?: string;
}

export function ProductImage({
  variant,
  imageUrl,
  detailImageUrl,
  alt,
  width,
  height,
  loading,
  className = "",
  imgClassName = "",
  showLoadingIndicator = false,
  compactPlaceholder = false,
  placeholderLabel = "Photo not available",
  loadingLabel = "Loading photo…",
}: ProductImageProps) {
  const candidates = useMemo(() => {
    if (variant === "detail") {
      return buildDetailImageCandidates({
        image_url: imageUrl,
        detail_image_url: detailImageUrl,
      });
    }
    return buildListingImageCandidates(imageUrl).map((url) => ({
      url,
      stage: "listing" as const,
    }));
  }, [variant, imageUrl, detailImageUrl]);

  const candidatesKey = useMemo(
    () => `${variant}::${candidates.map((c) => c.url).join("|")}`,
    [variant, candidates]
  );

  const [candidateIndex, setCandidateIndex] = useState<number | null>(() =>
    candidates.length > 0 ? 0 : null
  );
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Reset candidate state cleanly whenever upstream URLs or product identity change
  useEffect(() => {
    setCandidateIndex(candidates.length > 0 ? 0 : null);
    setLoadedUrl(null);
  }, [candidatesKey, candidates.length]);

  const activeCandidate =
    candidateIndex !== null && candidateIndex >= 0 && candidateIndex < candidates.length
      ? candidates[candidateIndex]
      : null;

  // Handle cached images that are already complete on mount/switch so loading shimmer never sticks
  useEffect(() => {
    const el = imgRef.current;
    if (!activeCandidate || !el) return;
    if (el.complete) {
      if (el.naturalWidth > 0) {
        setLoadedUrl(activeCandidate.url);
      } else {
        setCandidateIndex((prev) => advanceImageCandidateIndex(prev, candidates.length));
      }
    }
  }, [activeCandidate, candidates.length]);

  if (!activeCandidate) {
    return (
      <div
        role="img"
        aria-label={alt || placeholderLabel}
        data-image-variant={variant}
        data-image-stage="placeholder"
        className={`relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#E8F3EC] via-[#FFF7E8] to-[#F3EDE0] text-[#003D2B]/55 select-none ${className}`}
      >
        <div
          className={`flex items-center justify-center rounded-2xl bg-white/80 border border-[#003D2B]/10 shadow-2xs ${
            compactPlaceholder ? "h-8 w-8" : "h-11 w-11"
          }`}
        >
          <ImageOff
            className={compactPlaceholder ? "h-4 w-4 text-[#003D2B]/55" : "h-5 w-5 text-[#003D2B]/55"}
          />
        </div>
        {!compactPlaceholder && (
          <span className="mt-1.5 px-2 text-center text-[10px] font-bold text-[#003D2B]/65">
            {placeholderLabel}
          </span>
        )}
      </div>
    );
  }

  const isLoaded = loadedUrl === activeCandidate.url;
  const effectiveLoading = loading ?? (variant === "detail" ? "eager" : "lazy");

  return (
    <div
      data-image-variant={variant}
      data-image-stage={activeCandidate.stage}
      className={`relative h-full w-full overflow-hidden bg-[#E8F3EC] ${className}`}
    >
      {showLoadingIndicator && !isLoaded && (
        <div
          aria-live="polite"
          className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#E8F3EC] via-[#FFF7E8] to-[#E8F3EC] motion-safe:animate-pulse"
        >
          <span className="rounded-full bg-white/85 px-2.5 py-1 text-[10px] font-bold text-[#003D2B]/70 shadow-2xs">
            {loadingLabel}
          </span>
        </div>
      )}
      <img
        ref={imgRef}
        src={activeCandidate.url}
        alt={alt}
        width={width}
        height={height}
        loading={effectiveLoading}
        decoding="async"
        onLoad={() => setLoadedUrl(activeCandidate.url)}
        onError={() => {
          setLoadedUrl(null);
          setCandidateIndex((prev) => advanceImageCandidateIndex(prev, candidates.length));
        }}
        className={`h-full w-full object-cover ${
          showLoadingIndicator
            ? `transition-opacity duration-200 ${isLoaded ? "opacity-100" : "opacity-0"}`
            : ""
        } ${imgClassName}`}
      />
    </div>
  );
}

interface MerchantCoverImageProps {
  coverImageUrl?: string | null;
  alt: string;
  width?: number;
  height?: number;
  loading?: "lazy" | "eager";
  className?: string;
  imgClassName?: string;
  compactPlaceholder?: boolean;
}

export function MerchantCoverImage({
  coverImageUrl,
  alt,
  width,
  height,
  loading = "lazy",
  className = "",
  imgClassName = "",
  compactPlaceholder = false,
}: MerchantCoverImageProps) {
  const validUrl = isRenderableImageUrl(coverImageUrl) ? coverImageUrl.trim() : null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!validUrl || failedUrl === validUrl) {
    return (
      <div
        role="img"
        aria-label={alt}
        data-image-variant="merchant-cover"
        data-image-stage="placeholder"
        className={`flex h-full w-full items-center justify-center bg-gradient-to-br from-[#003D2B] via-[#0B5A42] to-[#136F52] text-[#FFC400]/85 select-none ${className}`}
      >
        <div
          className={`flex items-center justify-center rounded-2xl bg-white/10 border border-white/15 ${
            compactPlaceholder ? "h-8 w-8" : "h-12 w-12"
          }`}
        >
          <Store className={compactPlaceholder ? "h-4 w-4" : "h-6 w-6"} />
        </div>
      </div>
    );
  }

  return (
    <img
      src={validUrl}
      alt={alt}
      width={width}
      height={height}
      loading={loading}
      decoding="async"
      data-image-variant="merchant-cover"
      data-image-stage="listing"
      onError={() => setFailedUrl(validUrl)}
      className={`h-full w-full object-cover ${imgClassName}`}
    />
  );
}
