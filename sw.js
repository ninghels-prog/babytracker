/* Garde une copie de l'app sur l'appareil pour l'ouvrir sans réseau.
   Changer VERSION à chaque publication : c'est ce qui déclenche la mise à jour.
   Les données des enfants ne passent jamais par ici. */
const PREFIXE = "babytracker-multi-";
const VERSION = PREFIXE + "0.13.0";
const FICHIERS = ["./", "index.html", "style.css", "js/ambiance.js", "js/regles.js", "js/installation.js", "js/verrou.js", "js/stockage.js", "js/app.js", "manifest.webmanifest",
  "icons/icone-180.png", "icons/icone-192.png", "icons/icone-512.png", "icons/icone-512-masque.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((noms) => Promise.all(noms.filter((n) => n.startsWith(PREFIXE) && n !== VERSION).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((r) => r || fetch(e.request)));
});
