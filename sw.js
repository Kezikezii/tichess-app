// Keeps the whole app on the phone, so it opens without internet. build.mjs fills
// in the file list and a version made from their contents. A new version is
// fetched in the background and used the next time Tichess is opened.
const VERSION = "d8e411e2522a";
const FILES = ["icon-180.png","icon-512.png","index.html","js/app.js","js/board.js","js/data.js","js/engine.js","js/explain.js","js/logic.js","js/sound.js","logo.png","manifest.json","pieces/bB.svg","pieces/bK.svg","pieces/bN.svg","pieces/bP.svg","pieces/bQ.svg","pieces/bR.svg","pieces/wB.svg","pieces/wK.svg","pieces/wN.svg","pieces/wP.svg","pieces/wQ.svg","pieces/wR.svg","sounds/LICENCE.txt","sounds/crisp0.ogg","sounds/crisp1.ogg","sounds/crisp2.ogg","sounds/crisp3.ogg","sounds/firm0.ogg","sounds/firm1.ogg","sounds/firm2.ogg","sounds/firm3.ogg","sounds/firm4.ogg","sounds/light0.ogg","sounds/light1.ogg","sounds/light2.ogg","sounds/light3.ogg","sounds/light4.ogg","sounds/natural0.ogg","sounds/natural1.ogg","sounds/natural2.ogg","sounds/soft0.ogg","sounds/soft1.ogg","sounds/soft2.ogg","sounds/soft3.ogg","sounds/soft4.ogg","start.css","start.js","styles.css","vendor/Copying.txt","vendor/chess.js","vendor/stockfish-19-single.js","vendor/stockfish.wasm","vendor/stockfish.wasm.js"];
const SHELL = "tichess-shell-" + VERSION;

self.addEventListener("install", (e) => e.waitUntil(
  caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))));

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("tichess-shell-") && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("message", (e) => { if (e.data === "use-now") self.skipWaiting(); });

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const shell = await caches.open(SHELL);
    if (e.request.mode === "navigate") return (await shell.match("index.html")) || fetch(e.request);
    return (await shell.match(e.request, { ignoreSearch: true })) || (await caches.match(e.request)) || fetch(e.request);
  })());
});
