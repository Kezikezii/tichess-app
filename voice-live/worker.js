// The coach's voice on the phone, for sentences about your own games. It runs on
// the phone itself, beside the app so the board never freezes.
import * as ort from "./ort.js";
import { phonemize } from "./phonemizer.js";

// Kept on the phone after the first time.
async function get(file) {
  const url = new URL(file, import.meta.url).href;
  const kept = await caches.open("tichess-voice-1");
  let res = await kept.match(url);
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(file + " " + res.status);
    await kept.put(url, res.clone());
  }
  return res.arrayBuffer();
}

const ready = (async () => {
  const [wasm, model, words] = await Promise.all([get("ort.wasm"), get("coach.onnx"), get("coach.json")]);
  ort.env.wasm.wasmPaths = { mjs: new URL("ort-wasm.js", import.meta.url).href };
  ort.env.wasm.wasmBinary = wasm;
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  const cfg = JSON.parse(new TextDecoder().decode(words));
  cfg.sounds = new RegExp([...cfg.vowel_clusters.map((c) => c.join("")), "[^]"].join("|"), "gu");
  return { session, cfg };
})();

async function speak(text) {
  const { session, cfg } = await ready;
  const map = cfg.phoneme_id_map;
  const ids = [...map["^"], ...map._];
  // Punctuation is kept, because that is what makes it pause.
  // A tiny pause where a square would run into the word before it: "to e4", "takes d8".
  text = text.replace(/\b(to|play|plays|played|takes) (?=e[1-8]\b|[a-h]8\b)/g, "$1, ");
  for (const part of text.split(/(\s*[;:,.!?]+\s*)/)) {
    const sounds = /^\s*[;:,.!?]+\s*$/.test(part) ? part : part ? (await phonemize(part, "en-us")).join(" ").replace(/oː/g, "ɔː") : ""; // it was never taught the first, so "four" came out as "fair"
    // "eye", "ay", "ow", "oh" and "oy" are two letters but one sound with its own
    // number. Sent as two, "knight" comes out as "knit" and "five" as "fiv".
    for (const c of sounds.normalize("NFD").match(cfg.sounds) || []) if (map[c]) ids.push(...map[c], ...map._);
  }
  ids.push(...map.$);
  // The last three numbers: how much it varies, how slow, how uneven. Steady and a little slow is clearest.
  const out = await session.run({
    input: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.of(BigInt(ids.length)), [1]),
    scales: new ort.Tensor("float32", Float32Array.of(0.33, 1.12, 0.2), [3]),
  });
  return wav(Object.values(out)[0].data, cfg.audio.sample_rate);
}

function wav(pcm, rate) {
  let peak = 0.01, sum = 0;
  for (const s of pcm) { peak = Math.max(peak, Math.abs(s)); sum += s * s; }
  const gain = Math.min(0.95 / peak, 0.09 / Math.sqrt(sum / pcm.length + 1e-9));
  const b = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const put = (at, s) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF"); b.setUint32(4, 36 + pcm.length * 2, true); put(8, "WAVEfmt ");
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
  put(36, "data"); b.setUint32(40, pcm.length * 2, true);
  pcm.forEach((s, i) => b.setInt16(44 + i * 2, Math.round(s * gain * 32767), true));
  return b.buffer;
}

let queue = ready.then(() => postMessage({ id: 0 }), (e) => postMessage({ failed: String(e) }));
onmessage = ({ data: { id, text } }) => {
  queue = queue.then(() => speak(text)).then((sound) => postMessage({ id, sound }, [sound]), () => postMessage({ id, sound: null }));
};
