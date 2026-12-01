import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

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
 * User-scoped server Supabase client that enforces PostgreSQL RLS (`auth.uid()`)
 * using the verified caller's JWT. NEVER uses SUPABASE_SERVICE_ROLE_KEY.
 */
export function createSupabaseUserServerClient(accessToken: string): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!isConfigured(url) || !isConfigured(anonKey) || !accessToken.trim()) {
    return null;
  }
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken.trim()}`,
      },
    },
  });
}

/**
 * Extracts and verifies a Supabase Auth Bearer JWT from an incoming request.
 * Returns the verified `User` plus an RLS-enforced Supabase client bound to that user.
 */
export async function authenticateConsumerRequest(request: Request): Promise<{
  user: User;
  accessToken: string;
  userClient: SupabaseClient;
} | null> {
  const authHeader = request.headers.get("authorization") || request.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = match?.[1]?.trim();
  if (!accessToken || accessToken.length < 20) {
    return null;
  }

  const userClient = createSupabaseUserServerClient(accessToken);
  if (!userClient) {
    return null;
  }

  const { data, error } = await userClient.auth.getUser(accessToken);
  if (error || !data?.user?.id) {
    return null;
  }

  return {
    user: data.user,
    accessToken,
    userClient,
  };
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
