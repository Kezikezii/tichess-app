// The home screen version. In Safari it only explains how to add the icon, so
// the game is never shown with a search bar around it. Opened from the icon, it
// downloads the coach once, keeps it on the phone, then starts the app.
(() => {
  const ENGINE = "vendor/stockfish-19-single.wasm";
  const SIZE = 99169054;
  const box = document.createElement("div");
  box.id = "start";
  const say = (html) => { box.innerHTML = `<img src="icon-180.png" alt=""><h1>Tichess</h1>${html}`; };
  document.body.appendChild(box);

  const fromIcon = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  if (!fromIcon) {
    say(`<ol><li>Tap the <b>three dots</b> or the <b>Share</b> button in Safari.</li>
      <li>Tap <b>Share</b> if you see it, then <b>Add to Home Screen</b>. It may be under <b>View More</b>.</li>
      <li>Leave <b>Open as Web App</b> switched on and tap <b>Add</b>.</li></ol>
      <p>Then close Safari and open Tichess from its icon.</p>`);
    return;
  }

  async function getCoach() {
    const cache = await caches.open("tichess-engine-19.0.2");
    if (await cache.match(ENGINE)) return;
    say(`<p>Getting your coach ready. This only happens once, so stay on Wi-Fi and keep Tichess open.</p><progress max="100" value="0"></progress><p id="startPct">0%</p>`);
    const res = await fetch(ENGINE);
    if (!res.ok) throw new Error("engine " + res.status);
    const reader = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      const pct = Math.min(100, Math.floor((got / SIZE) * 100));
      box.querySelector("progress").value = pct;
      box.querySelector("#startPct").textContent = pct + "%";
    }
    if (got !== SIZE) throw new Error("engine came down incomplete: " + got);
    await cache.put(ENGINE, new Response(new Blob(parts), { headers: { "Content-Type": "application/wasm" } }));
  }

  const within = (ms, p) => Promise.race([p, new Promise((r) => setTimeout(r, ms, null))]);

  // A newer version is used straight away, before the board appears. Without
  // internet, or on a slow connection, the one on the phone opens instead.
  async function update(reg) {
    if (sessionStorage.getItem("updated")) return false;
    await within(4000, reg.update().catch(() => {}));
    const w = reg.waiting || reg.installing;
    if (!w) return false;
    if (w.state === "installing") await within(12000, new Promise((r) => { w.onstatechange = r; }));
    if (w.state !== "installed") return false;
    const swapped = new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", () => r(true), { once: true }));
    w.postMessage("use-now");
    if (!await within(4000, swapped)) return false;
    sessionStorage.setItem("updated", "1");
    location.reload();
    return true;
  }

  // The screen must not go dark while you think.
  const stayAwake = () => { if (!document.hidden && navigator.wakeLock) navigator.wakeLock.request("screen").catch(() => {}); };

  async function start() {
    say("<p>Setting up the board.</p>");
    try {
      const reg = await navigator.serviceWorker.register("sw.js").catch((e) => { if (!navigator.serviceWorker.controller) throw e; });
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve, reject) => {
          navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
          const w = reg.installing;
          if (w) w.addEventListener("statechange", () => { if (w.state === "redundant") reject(new Error("files did not download")); });
          setTimeout(() => reject(new Error("set-up took too long")), 60000);
          if (reg.active) location.reload();
        });
      }
      else if (reg && await update(reg)) return;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      await getCoach();
    } catch (e) {
      console.error(e);
      say("<p>The download did not finish. Check your internet and try again.</p><button>Try again</button>");
      box.querySelector("button").onclick = start;
      return;
    }
    window.phoneEngine = "vendor/stockfish-19-single.js";
    window.phoneVoice = "voice-live/worker.js";
    await import("./js/app.js");
    box.remove();
    stayAwake();
    document.addEventListener("visibilitychange", stayAwake);
  }
  start();
})();
