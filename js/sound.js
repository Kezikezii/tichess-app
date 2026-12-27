// Board sounds, made from real recordings of wood being knocked (see
// sounds/LICENCE.txt). Nothing here is generated: the old version used falling
// electronic tones, which is exactly what makes a sound feel like an arcade.
//
//   light  a piece being put down
//   firm   a heavier knock, for captures and endings
//
// A phone speaker cannot play the deep part of these, and what is left sounds
// like rubber. The phone has its own recordings instead, of real chess pieces
// being put down: soft, natural and crisp are three different sets.

const PHONE = typeof window !== "undefined" && !!window.phoneEngine;
const TAKES = PHONE ? { soft: 5, natural: 3, crisp: 4 } : { light: 5, firm: 5 };
let ctx = null;
let out = null;
let enabled = true;
let speedScale = 1;

// The same recordings, voiced three ways.
const TONES = PHONE ? {
  soft: { boost: 0, speed: 1 }, natural: { boost: 0, speed: 1 }, crisp: { boost: 0, speed: 1 },
} : {
  soft:    { boost: -7, speed: 0.92 },
  natural: { boost: 5, speed: 1 },
  crisp:   { boost: 9, speed: 1.12 },
};

const buffers = Object.fromEntries(Object.keys(TAKES).map((kind) => [kind, []]));
const last = {};
let pieces = "soft"; // which set the phone plays

// Each sound is a few knocks: [recording, seconds from now, loudness, speed].
// Speed also sets the pitch. Keep it near 1, or the wood stops sounding real.
// On the phone everything is one knock: two close together sound like a bounce.
export const SOUNDS = PHONE ? {
  move:    [["piece", 0, 0.8, 1]],
  capture: [["piece", 0, 1, 0.95]],
  castle:  [["piece", 0, 0.9, 1]],
  promote: [["piece", 0, 1, 1]],
  check:   [["piece", 0, 1, 1]],
  illegal: [["piece", 0, 0.35, 0.95]],
  start:   [["piece", 0, 0.7, 1]],
  end:     [["piece", 0, 1, 0.93]],
} : {
  move:    [["light", 0, 0.75, 1]],
  capture: [["light", 0, 0.6, 1.18], ["firm", 0.035, 0.75, 1.12]],
  castle:  [["light", 0, 0.7, 1], ["light", 0.13, 0.75, 0.95]],
  promote: [["light", 0, 0.7, 1], ["firm", 0.11, 0.65, 1.2]],
  check:   [["light", 0, 0.75, 1], ["light", 0.09, 0.6, 1.2]],
  illegal: [["firm", 0, 0.3, 0.9]],
  start:   [["light", 0, 0.5, 0.95], ["light", 0.12, 0.6, 1]],
  end:     [["firm", 0, 0.65, 1.1], ["firm", 0.2, 0.75, 0.92]],
};

// A little extra crispness, because the contact click is what feels satisfying
// and small laptop speakers lose it.
export function makeOutput(c, tone = "natural", volume = 80) {
  const crisp = c.createBiquadFilter();
  crisp.type = "highshelf";
  crisp.frequency.value = 1800;
  crisp.gain.value = TONES[tone].boost;
  const master = c.createGain();
  master.gain.value = volume / 80;
  crisp.connect(master).connect(c.destination);
  pieces = tone;
  speedScale = TONES[tone].speed;
  return crisp;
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
  for (const [group, delay, loudness, speed] of SOUNDS[name]) {
    const kind = PHONE ? pieces : group;
    let take = Math.floor(Math.random() * (TAKES[kind] - 1));
    if (take >= last[kind]) take++;
    if (last[kind] === undefined) take = 0;
    if (!buffers[kind][take]) continue;
    last[kind] = take;
    const src = c.createBufferSource();
    src.buffer = buffers[kind][take];
    src.playbackRate.value = speed * speedScale * (0.97 + Math.random() * 0.06);
    const gain = c.createGain();
    gain.gain.value = loudness * (0.92 + Math.random() * 0.08);
    src.connect(gain).connect(dest);
    src.start(t + delay);
  }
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
  if (ctx) out = makeOutput(ctx, TONES[tone] ? tone : "natural", volume);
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
