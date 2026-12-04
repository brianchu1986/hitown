"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Session } from "@supabase/supabase-js";
import type { AdminAiOverview } from "@/lib/ai/admin-overview";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Credential = { userId: string; token: string };
export type AdminAiRequest = (path: string, init?: RequestInit) => Promise<Response>;
type Result =
  | { credential: Credential; query: string; state: "ready"; data: AdminAiOverview }
  | { credential: Credential; query: string; state: "denied" | "unavailable" };

export function useAdminAiOverview(range: string, page: number, refresh: number) {
  const current = useRef<Credential | null>(null);
  const generation = useRef(0);
  const [credential, setCredential] = useState<Credential | null | undefined>(undefined);
  const [result, setResult] = useState<Result | null>(null);
  const request: AdminAiRequest = useCallback(async (path, init) => {
    if (!credential || current.current !== credential) throw new Error("Session changed");
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${credential.token}`);
    const response = await fetch(`/api/admin/ai/${path}`, { ...init, headers, cache: "no-store", redirect: "error" });
    if (current.current !== credential) throw new Error("Session changed");
    return response;
  }, [credential]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setCredential(null);
      return;
    }
    let mounted = true;
    const updateSession = (session: Session | null) => {
      if (!mounted) return;
      generation.current += 1;
      const next = session?.user && !session.user.is_anonymous && session.access_token
        ? { userId: session.user.id, token: session.access_token }
        : null;
      if (next && current.current?.userId === next.userId && current.current.token === next.token) return;
      current.current = next;
      setResult(null);
      setCredential(next);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      updateSession(session);
    });
    const hide = () => flushSync(() => updateSession(null));
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const started = generation.current;
      setCredential(undefined);
      void supabase.auth.getSession().then(({ data }) => {
        if (started === generation.current) updateSession(data.session);
      }, () => {
        if (started === generation.current) updateSession(null);
      });
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      mounted = false;
      current.current = null;
      subscription.unsubscribe();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  const query = `${range}:${page}:${refresh}`;
  useEffect(() => {
    if (!credential) return;
    const controller = new AbortController();
    const args = new URLSearchParams({ range, page: String(page) });
    const stillCurrent = () => !controller.signal.aborted && current.current === credential;
    async function load(identity: Credential) {
      try {
        const response = await fetch(`/api/admin/ai/overview?${args}`, {
          headers: { Authorization: `Bearer ${identity.token}` },
          cache: "no-store",
          signal: controller.signal,
          redirect: "error",
        });
        if (!response.ok) {
          if (stillCurrent()) {
            const denied = response.status === 401 || response.status === 403;
            setResult({ credential: identity, query, state: denied ? "denied" : "unavailable" });
          }
          return;
        }
        const data = await response.json() as AdminAiOverview;
        if (stillCurrent()) setResult({ credential: identity, query, state: "ready", data });
      } catch {
        if (stillCurrent()) setResult({ credential: identity, query, state: "unavailable" });
      }
    }
    void load(credential);
    return () => controller.abort();
  }, [credential, range, page, query]);

  if (credential === undefined) return { state: "checking" } as const;
  if (!credential) return { state: "signed_out" } as const;
  if (result?.credential !== credential) return { state: "checking" } as const;
  if (result.state !== "ready") {
    return { state: result.query === query ? result.state : "checking" } as const;
  }
  return { state: "ready", data: result.data, busy: result.query !== query, request, accountId: credential.userId } as const;
}
