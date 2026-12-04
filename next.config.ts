import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  // Keep @openai/agents packages external during Next.js server Webpack bundling so
  // @opennextjs/cloudflare's esbuild (`conditions: ["workerd"]`) resolves the official
  // `@openai/agents-core/_shims` workerd runtime shim (`shims-workerd.mjs`) instead of
  // Next.js pre-bundling the Node.js `shims-node.mjs` (whose `AsyncLocalStorage.enterWith()`
  // is not implemented in Cloudflare workerd).
  serverExternalPackages: [
    "@openai/agents",
    "@openai/agents-core",
    "@openai/agents-openai",
    "@openai/agents-realtime",
  ],
  env: {
    NEXT_PUBLIC_HITOWN_COMMUNITY_EVENT_POLICY_URL:
      process.env.NEXT_PUBLIC_HITOWN_COMMUNITY_EVENT_POLICY_URL ??
      "https://niagaai.my/hitown/policies/community-event-policy",
    NEXT_PUBLIC_HITOWN_EVENT_SUBMISSION_TERMS_URL:
      process.env.NEXT_PUBLIC_HITOWN_EVENT_SUBMISSION_TERMS_URL ??
      "https://niagaai.my/hitown/policies/event-submission-terms",
    NEXT_PUBLIC_HITOWN_EVENT_POLICY_VERSION:
      process.env.NEXT_PUBLIC_HITOWN_EVENT_POLICY_VERSION ?? "2026-12-03-v1",
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.r2.dev",
      },
      {
        protocol: "https",
        hostname: "fgbjokhxdhbrcdlxeuhw.supabase.co",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  async headers() {
    return [
      ...["/admin/:path*", "/api/admin/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
        ],
      },
      {
        source: "/manifest.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/manifest+json; charset=utf-8",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
