const CACHE_PREFIX = "hitown-pwa-";
const CACHE_NAME = "hitown-pwa-v7";
const OFFLINE_FALLBACK_URL = "/offline";

const PRECACHE_ASSETS = [
  OFFLINE_FALLBACK_URL,
  "/manifest.json",
  "/images/logo.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/icon-512x512-maskable.png",
  "/icons/apple-touch-icon.png",
];

// Public informational shells safe to serve when offline (never live catalog pages or private routes)
const SAFE_OFFLINE_SHELL_PATHS = new Set([
  OFFLINE_FALLBACK_URL,
  "/me",
  "/become-a-merchant",
]);

function isSensitiveOrPrivateRequest(request, url) {
  if (url.origin !== self.location.origin) return true;
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname === "/admin" ||
    url.pathname.startsWith("/admin/") ||
    url.pathname === "/requests" ||
    url.pathname.startsWith("/requests/") ||
    url.pathname.startsWith("/request/")
  ) {
    return true;
  }
  if (url.searchParams.has("token")) return true;
  if (
    request.headers.has("authorization") ||
    request.headers.has("x-guest-access-token")
  ) {
    return true;
  }
  return false;
}

function isStaticAssetPath(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/images/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/manifest.json" ||
    pathname === "/favicon.ico"
  );
}

function isCacheablePublicResponse(response) {
  if (!response || response.status !== 200 || response.type !== "basic") {
    return false;
  }
  const cacheControl = (response.headers.get("cache-control") || "").toLowerCase();
  if (cacheControl.includes("no-store") || cacheControl.includes("private")) {
    return false;
  }
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS).catch(() => {}))
  );
  // Do NOT force-call skipWaiting() here; wait for explicit user-triggered SKIP_WAITING
  // so active forms, carts, or in-flight inquiry submissions are never disrupted mid-session.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
  if (data.type === "GET_VERSION" && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ cacheName: CACHE_NAME });
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Strictly never cache API responses, private routes, tokens, or auth-bearing requests
  if (isSensitiveOrPrivateRequest(request, url)) {
    return;
  }

  // Stale-while-revalidate for static assets (fast native-feeling loads, zero PII)
  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(request).then((cached) => {
          const networkPromise = fetch(request)
            .then((response) => {
              if (isCacheablePublicResponse(response)) {
                cache.put(request, response.clone());
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkPromise;
        })
      )
    );
    return;
  }

  // Network-first for public HTML navigations.
  // Live catalog pages (/, /explore, /deals, /m/*) are NEVER cached as stale catalog data;
  // when offline, present the localized `/offline` fallback cleanly instead.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (
            SAFE_OFFLINE_SHELL_PATHS.has(url.pathname) &&
            isCacheablePublicResponse(response)
          ) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          if (SAFE_OFFLINE_SHELL_PATHS.has(url.pathname)) {
            const cachedShell = await cache.match(request);
            if (cachedShell) return cachedShell;
          }
          const offlinePage = await cache.match(OFFLINE_FALLBACK_URL);
          if (offlinePage) return offlinePage;
          return new Response("Offline — please reconnect to browse Hi!Town.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        })
    );
  }
});

// ============================================================================
// Phase 2 Web Push Readiness Hooks (dormant — no permission prompts or active
// subscriptions are requested in Phase 1).
// ============================================================================
const SAFE_NOTIFICATION_PATH_RE =
  /^\/(?:$|explore$|deals$|requests(?:\/[A-Za-z0-9_-]+)?$|m\/[A-Za-z0-9_-]+$|me$|become-a-merchant$)/;

function sanitizeNotificationPath(rawUrl, fallbackPath) {
  if (typeof rawUrl !== "string") return fallbackPath;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallbackPath;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin !== self.location.origin) {
      return fallbackPath;
    }
    if (!SAFE_NOTIFICATION_PATH_RE.test(parsed.pathname)) {
      return fallbackPath;
    }
    if (parsed.searchParams.has("token")) {
      return fallbackPath;
    }
    return parsed.pathname + parsed.search;
  } catch {
    return fallbackPath;
  }
}

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = null;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  if (!payload || typeof payload.title !== "string") return;
  const targetUrl = sanitizeNotificationPath(payload.url, "/requests");
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: typeof payload.body === "string" ? payload.body : "",
      icon: "/icons/icon-192x192.png",
      badge: "/icons/icon-192x192.png",
      data: { url: targetUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetPath = sanitizeNotificationPath(event.notification?.data?.url, "/");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client && client.url.startsWith(self.location.origin)) {
          if ("navigate" in client) {
            return client.navigate(targetPath).then(() => client.focus());
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetPath);
      }
      return undefined;
    })
  );
});
