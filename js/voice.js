// The coach's voice. Everything here is free and nothing leaves the device.
//   lessons        recorded in advance (voice/, made by voice-engine/record.mjs)
//   your own games made on the spot, by the laptop shell or by the phone's worker
//   if neither     the voice that came with the computer or phone
import CLIPS from "../voice/clips.js";

const synth = typeof speechSynthesis !== "undefined" ? speechSynthesis : null;
const RATE = { slow: 0.85, normal: 1, fast: 1.2 };
const DEVICE_RATE = { slow: 0.8, normal: 0.95, fast: 1.15 };
const PIECE = { N: "knight", B: "bishop", R: "rook", Q: "queen", K: "king" };

let mode = "all", pace = "normal", chosen = "";
let ready = false; // phones and browsers stay silent until the first press
let turn = 0;
let speaking = false;
let onChange = () => {};
const held = new Set(); // Chrome forgets to say a sentence ended if nothing holds on to it

const SAN = "(?:\\bO-O(?:-O)?|\\b[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8](?:=[NBRQ])?)[+#]?";

// "Nxe5+" is said as "knight takes e5, check".
export function spoken(text) {
  return text
    // A list of moves needs a pause between them.
    .replace(new RegExp(`(${SAN}) (?=${SAN}(?![a-z0-9]))`, "g"), "$1, ")
    .replace(/\bO-O-O\b/g, "castles queen side").replace(/\bO-O\b/g, "castles")
    .replace(/\b([NBRQK])([a-h]?[1-8]?)(x?)([a-h][1-8])([+#]?)/g, (_, p, from, x, to, end) =>
      `${PIECE[p]}${from ? " from " + from : ""} ${x ? "takes" : "to"} ${to}${end === "#" ? ", checkmate" : end ? ", check" : ""}`)
    .replace(/\b([a-h])x([a-h][1-8])/g, "$1 pawn takes $2")
    .replace(/=([NBRQ])/g, (_, p) => ", and becomes a " + PIECE[p])
    .replace(/([a-h][1-8]|queen|rook|bishop|knight)\+/g, "$1, check").replace(/([a-h][1-8]|queen|rook|bishop|knight)#/g, "$1, checkmate")
    // The letter, not the word "a". And Ruy is said Roo-ee.
    .replace(/\b(the|your|their) a(?= pawns?\b| file\b| line\b| and [b-h] pawns)/gi, "$1 eh").replace(/\bRuy\b/g, "Roo-ee")
    .replace(/\s+/g, " ").trim();
}
export const sentences = (words) => words.match(/[^.!?]+[.!?]*/g).map((s) => s.trim()).filter(Boolean);
export function clipName(words) {
  let h = 0xcbf29ce484222325n;
  for (const c of words) h = ((h ^ BigInt(c.codePointAt(0))) * 0x100000001b3n) & 0xffffffffffffffffn;
  return h.toString(36);
}

// How long it takes to read, for when the voice is off or a phone has none.
export const readingTime = (text) => 900 + (text.split(/\s+/).length * 330) / RATE[pace];

export const voices = () => (synth ? synth.getVoices().filter((v) => /^en/i.test(v.lang)) : []);
// The backup is a woman too, so the coach never changes into someone else.
const WOMAN = /female|hazel|susan|sonia|libby|maisie|zira|aria|jenny|kate|serena|martha|stephanie|samantha|ava|allison|karen|moira|tessa|fiona|catherine|nicky|victoria/i;
export function pickVoice(all = voices()) {
  const women = all.filter((v) => WOMAN.test(v.name));
  return all.find((v) => v.name === chosen) || women.find((v) => /natural|premium|enhanced/i.test(v.name)) ||
    women.find((v) => /GB/i.test(v.lang) && v.localService) || women.find((v) => v.localService) || women[0] || all[0] || null;
}

function mark(on) {
  if (speaking === on) return;
  speaking = on;
  onChange(on);
}

let finish = null; // ends the sound that is playing now
export function stop() {
  turn++;
  if (synth && (synth.speaking || synth.pending)) synth.cancel();
  if (finish) finish();
  mark(false);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- recordings

const clips = new Set(CLIPS);
const fetched = new Map(); // the last few, so the next step starts at once
async function clip(name) {
  if (!fetched.has(name)) {
    if (fetched.size > 30) fetched.delete(fetched.keys().next().value);
    fetched.set(name, (async () => {
      const url = new URL(`../voice/${name}.mp3`, import.meta.url).href;
      // The phone keeps what it has heard, so it works without internet later.
      const kept = window.phoneVoice ? await caches.open("tichess-voice-1") : null;
      const old = kept && await kept.match(url);
      if (old) return old.blob();
      const res = await fetch(url);
      if (!res.ok) throw new Error(url);
      if (kept) kept.put(url, res.clone()).catch(() => {});
      return res.blob();
    })().catch(() => { fetched.delete(name); return null; }));
  }
  return fetched.get(name);
}
export const prepare = (text) => { const n = clipName(spoken(text)); if (!chosen && mode !== "off" && clips.has(n)) clip(n); };

// ---- made on the spot

let worker = null, workerReady = false, workerFailed = false, asked = 0;
const waiting = new Map();
function startWorker() {
  if (worker || !window.phoneVoice) return;
  worker = new Worker(window.phoneVoice, { type: "module" });
  const fail = () => { workerReady = false; workerFailed = true; for (const f of waiting.values()) f(null); waiting.clear(); };
  worker.onerror = fail;
  worker.onmessage = ({ data: { id, sound, failed } }) => {
    if (failed) return fail();
    if (id === 0) workerReady = true;
    else { waiting.get(id)?.(sound); waiting.delete(id); }
  };
}
async function make(text) {
  let sound = null;
  // Still loading: a short wait is better than starting in another voice.
  for (let i = 0; i < 80 && worker && !workerReady && !workerFailed; i++) await wait(100);
  if (window.chessShell?.say) sound = await Promise.race([window.chessShell.say(text).catch(() => null), wait(12000)]);
  else if (workerReady) sound = await Promise.race([new Promise((r) => { waiting.set(++asked, r); worker.postMessage({ id: asked, text }); }), wait(12000)]);
  return sound ? new Blob([sound], { type: "audio/wav" }) : null;
}

const player = typeof Audio !== "undefined" ? new Audio() : null;
const play = (blob, text) => new Promise((done) => {
  const url = URL.createObjectURL(blob);
  const end = () => { clearTimeout(late); player.onended = player.onerror = finish = null; URL.revokeObjectURL(url); done(); };
  // Never leave a lesson stuck if the device does not say it has finished.
  let late = setTimeout(end, readingTime(text) * 2.5 + 4000);
  finish = () => { player.pause(); end(); };
  player.src = url;
  player.defaultPlaybackRate = player.playbackRate = RATE[pace];
  // If it cannot play, leave time to read instead.
  const readInstead = () => { if (finish) { clearTimeout(late); late = setTimeout(end, readingTime(text)); } };
  player.onended = end;
  player.onerror = readInstead;
  player.play().catch(readInstead);
});

// ---- the device's own voice

const sentence = (text) => new Promise((done) => {
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-GB";
  u.rate = DEVICE_RATE[pace];
  held.add(u);
  const end = () => { clearTimeout(late); held.delete(u); done(); };
  // Never leave a lesson stuck if the device does not say it has finished.
  const late = setTimeout(end, readingTime(text) * 2.5 + 3000);
  u.onend = u.onerror = end;
  synth.speak(u);
});

// Says it, and resolves to true once finished, or false if something else began.
export async function say(text) {
  stop();
  const mine = turn;
  const words = spoken(text);
  if (!words) return true;
  if (!ready || mode === "off") {
    await wait(readingTime(words));
    return mine === turn;
  }
  mark(true);
  const parts = sentences(words);
  // One voice all the way through: recordings only if there is one for every part.
  const names = chosen ? [] : clips.has(clipName(words)) ? [clipName(words)] : parts.every((s) => clips.has(clipName(s))) ? parts.map(clipName) : [];
  const recorded = names.length ? await Promise.all(names.map(clip)) : [];
  if (mine !== turn) return false;
  if (recorded.length && recorded.every(Boolean)) {
    for (const blob of recorded) {
      await play(blob, words);
      if (mine !== turn) return false;
    }
    mark(false);
    return true;
  }
  // Short pieces: it can start sooner, and the next is made while this one plays.
  let next = chosen ? null : make(parts[0]);
  for (let i = 0; i < parts.length; i++) {
    const blob = await next;
    if (mine !== turn) return false;
    next = blob && parts[i + 1] ? make(parts[i + 1]) : null;
    if (blob) await play(blob, parts[i]);
    else if (voices().length) await sentence(parts[i]);
    else await wait(readingTime(parts[i]));
    if (mine !== turn) return false;
  }
  mark(false);
  return true;
}

export const isSpeaking = () => speaking;
export const voiceMode = () => (ready ? mode : "off");

let warmed = false;
function warm() {
  if (warmed || !ready || mode === "off" || chosen) return;
  warmed = true;
  startWorker();
  window.chessShell?.say?.("").catch(() => {});
}

export function setVoice(v) {
  ({ mode, pace, chosen } = v);
  if (mode === "off") stop();
  warm();
}

const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";
export function startVoice(changed) {
  onChange = changed;
  // An iPhone only allows sound that began with a press, so begin with silence.
  const events = ["pointerup", "click", "keydown"];
  const wake = () => {
    if (!ready && synth) {
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      synth.speak(u);
    }
    ready = true;
    warm();
    const done = () => { for (const e of events) document.removeEventListener(e, wake, { capture: true }); };
    if (!player || !player.paused) return done();
    player.src = SILENCE;
    player.play().then(done, () => {});
  };
  for (const e of events) document.addEventListener(e, wake, { capture: true });
  addEventListener("pagehide", stop);
}
