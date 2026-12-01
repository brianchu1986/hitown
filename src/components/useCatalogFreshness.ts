"use client";

import { useEffect, useRef } from "react";
import {
  CLIENT_CATALOG_CHECK_INTERVAL_MS,
  evaluateClientCatalogFreshness,
} from "@/lib/catalog-freshness";

interface UseCatalogFreshnessOptions {
  /** Only actively check freshness when viewing an active town with loaded data. */
  enabled: boolean;
  /** Timestamp (ms) when the currently displayed catalog data was fetched/validated. */
  fetchedAtMs: number | null;
  /** Whether a refresh request is already running. */
  isRefreshing?: boolean;
  /** Triggered when data crosses 5m (or on reconnect/tab focus when stale) while online. */
  onBackgroundRefresh: () => void;
  /** Triggered when data crosses 10m strict expiry so stale items are never shown as current. */
  onExpire: () => void;
}

/**
 * Lightweight active catalog freshness watcher (30s interval + visibilitychange + online).
 * Ensures open pages proactively refresh stale live data and strictly expire data
 * older than 10 minutes instead of presenting outdated prices/availability as current.
 */
export function useCatalogFreshness({
  enabled,
  fetchedAtMs,
  isRefreshing = false,
  onBackgroundRefresh,
  onExpire,
}: UseCatalogFreshnessOptions): void {
  const refreshRef = useRef(onBackgroundRefresh);
  const expireRef = useRef(onExpire);
  const refreshingRef = useRef(isRefreshing);
  const lastRefreshAttemptRef = useRef(0);

  refreshRef.current = onBackgroundRefresh;
  expireRef.current = onExpire;
  refreshingRef.current = isRefreshing;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const evaluate = () => {
      const now = Date.now();
      const state = evaluateClientCatalogFreshness(fetchedAtMs, now);
      if (state === "fresh") return;

      if (state === "expired") {
        expireRef.current();
      }

      const online = typeof navigator === "undefined" ? true : navigator.onLine;
      if (
        online &&
        !refreshingRef.current &&
        now - lastRefreshAttemptRef.current >= 15_000
      ) {
        lastRefreshAttemptRef.current = now;
        refreshRef.current();
      }
    };

    const intervalId = window.setInterval(evaluate, CLIENT_CATALOG_CHECK_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        evaluate();
      }
    };

    const onOnline = () => {
      evaluate();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
    };
  }, [enabled, fetchedAtMs]);
}
