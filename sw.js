// Кэш — только для файлов игры; личный прогресс живёт отдельно в localStorage.
const CACHE = "beim-arzt-assets-v8";
const SHELL = [
  "./",
  "./index.html",
  "./css/style.css?v=3",
  "./js/words.js",
  "./js/voices.js?v=1",
  "./js/app.js?v=4",
  "./manifest.webmanifest",
  "./img/icon.svg",
  "./img/rose.webp",
  "./img/rose-still.png",
  "./img/lotus.webp",
  "./img/lotus-still.png",
  "./img/mek.webp",
  "./img/mek-still.png",
  "./img/rose-red.webp",
  "./img/rose-red-still.png",
  "./img/lily.webp",
  "./img/lily-still.png",
  "./img/aster.webp",
  "./img/aster-still.png",
  "./img/tulip.webp",
  "./img/tulip-still.png",
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("beim-arzt-assets-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(new URL(self.registration.scope).pathname)
  )
    return;
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() =>
            request.mode === "navigate"
              ? caches.match("./index.html")
              : Response.error(),
          ),
    ),
  );
});
