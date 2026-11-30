const CACHE_NAME = "hitown-pwa-v2";
const STATIC_ASSETS = [
  "/manifest.json",
  "/images/logo.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
];

function isSensitiveOrPrivateRequest(request, url) {
  if (url.origin !== self.location.origin) return true;
  if (
    url.pathname.startsWith("/api/") ||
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
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Strictly never cache API responses, private inquiry pages, tokens, or auth-bearing requests
  if (isSensitiveOrPrivateRequest(request, url)) {
    return;
  }

  // Stale-while-revalidate for static assets (instant repeat loads, zero PII)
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

  // Network-first for public HTML navigation shells (never caches private/no-store responses)
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheablePublicResponse(response)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match("/")))
    );
  }
});
