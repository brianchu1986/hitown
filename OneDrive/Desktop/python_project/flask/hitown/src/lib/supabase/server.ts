import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function isConfigured(val: string | undefined): val is string {
  return Boolean(val && !val.includes("your-supabase"));
}

/**
 * Public read-only server Supabase client (respects RLS).
 */
export function createSupabaseAnonServerClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!isConfigured(url) || !isConfigured(anonKey)) {
    return null;
  }
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Strictly server-side Service Role client.
 * NEVER import this in any client component or expose SUPABASE_SERVICE_ROLE_KEY to the browser.
 */
export function createSupabaseServiceClient(): SupabaseClient | null {
  if (typeof window !== "undefined") {
    throw new Error("createSupabaseServiceClient must only be called on the server.");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!isConfigured(url) || !isConfigured(serviceKey)) {
    return null;
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
