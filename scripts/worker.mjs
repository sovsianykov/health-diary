import { Serwist } from "serwist";

const entries = __ENTRIES__;
const paths = new Set(entries.map(entry => entry.url));
const worker = new Serwist({
  precacheEntries: entries,
  clientsClaim: true,
  precacheOptions: {
    cacheName: "health-diary-shell",
    fetchOptions: { credentials: "omit", redirect: "error", cache: "reload" },
    plugins: [{
      cacheWillUpdate: async ({ response }) =>
        response.status === 200 && !response.redirected &&
        !/private|no-store/i.test(response.headers.get("cache-control") ?? "")
          ? response : null,
    }],
  },
});

self.addEventListener("install", worker.handleInstall);
self.addEventListener("activate", worker.handleActivate);

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.search || url.hash || request.headers.has("authorization") ||
      request.headers.has("range") || request.headers.has("rsc") ||
      request.headers.has("next-router-state-tree")) return;

  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(new Response(__SHELL__, { headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    }}));
  } else if (paths.has(url.pathname)) {
    event.respondWith(worker.matchPrecache(url.href).then(hit => hit ?? fetch(request)));
  }
});

self.addEventListener("message", event => {
  if (event.data !== "HD_CHECK" || !event.ports[0]) return;
  event.waitUntil((async () => {
    for (const path of paths) {
      const hit = await worker.matchPrecache(path);
      if (!hit) return false;
      await hit.body?.cancel();
    }
    return true;
  })().catch(() => false).then(ok => event.ports[0].postMessage(ok)));
});
