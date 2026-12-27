// Board sounds: recordings of real chess pieces being put down on a board (see
// sounds/LICENCE.txt). Nothing here is generated. Soft, natural and crisp are
// three different sets, and how many recordings each one has:
const TAKES = { soft: 5, natural: 3, crisp: 4 };

// A phone speaker drops the deep part of a knock. The laptop would play it and
// sound heavier, so it is taken out there, to make both sound the same.
const PHONE = typeof window !== "undefined" && !!window.phoneEngine;
const LAPTOP_GAIN = 4;

let ctx = null;
let out = null;
let enabled = true;
let pieces = "soft";

const buffers = { soft: [], natural: [], crisp: [] };
let last = -1;

// Loudness and speed. Speed also sets the pitch: keep it near 1, or the wood
// stops sounding real. Always one knock: two close together sound like a bounce.
export const SOUNDS = {
  move: [0.8, 1],
  capture: [1, 0.95],
  castle: [0.9, 1],
  promote: [1, 1],
  check: [1, 1],
  illegal: [0.35, 0.95],
  start: [0.7, 1],
  end: [1, 0.93],
};

export function makeOutput(c, tone = "soft", volume = 80) {
  pieces = tone;
  const master = c.createGain();
  master.gain.value = volume / 80;
  master.connect(c.destination);
  if (PHONE) return master;
  master.gain.value *= LAPTOP_GAIN;
  const deep = c.createBiquadFilter();
  deep.type = "highpass";
  deep.frequency.value = 700;
  deep.connect(master);
  return deep;
}

export async function loadSounds(c) {
  await Promise.all(Object.keys(buffers).flatMap((kind) =>
    Array.from({ length: TAKES[kind] }, async (_, i) => {
      const data = await (await fetch(`sounds/${kind}${i}.ogg`)).arrayBuffer();
      buffers[kind][i] = await c.decodeAudioData(data);
    })));
}

// No two knocks in a row use the same recording, and each one lands slightly
// differently, the way a hand does.
export function schedule(c, dest, name, t) {
  const [loudness, speed] = SOUNDS[name];
  let take = Math.floor(Math.random() * (TAKES[pieces] - 1));
  if (take >= last) take++;
  if (!buffers[pieces][take]) return;
  last = take;
  const src = c.createBufferSource();
  src.buffer = buffers[pieces][take];
  src.playbackRate.value = speed * (0.97 + Math.random() * 0.06);
  const gain = c.createGain();
  gain.gain.value = loudness * (0.92 + Math.random() * 0.08);
  src.connect(gain).connect(dest);
  src.start(t);
}

async function play(name) {
  if (!enabled || !ctx) return;
  // Sound is blocked until the first click. Anything asked for before then is
  // dropped rather than saved up and played on top of your first move.
  const asked = performance.now();
  if (ctx.state !== "running") await ctx.resume();
  if (performance.now() - asked < 300) schedule(ctx, out, name, ctx.currentTime);
}

if (typeof AudioContext !== "undefined") {
  ctx = new AudioContext({ latencyHint: "interactive" });
  out = makeOutput(ctx);
  loadSounds(ctx).catch((e) => console.error("sounds did not load", e));
}

export function setSound({ on, volume, tone }) {
  enabled = on && volume > 0;
  if (ctx) out = makeOutput(ctx, TAKES[tone] ? tone : "soft", volume);
}

export const playSample = (name) => play(name);

export function soundFor(game, move) {
  if (game.isCheck()) return "check";
  if (move.promotion) return "promote";
  if (move.captured) return "capture";
  if (/[kq]/.test(move.flags)) return "castle";
  return "move";
}

export const playMove = (game, move) => play(soundFor(game, move));
export const playIllegal = () => play("illegal");
export const playGameEnd = () => setTimeout(() => play("end"), 260);
export const playStart = () => play("start");
