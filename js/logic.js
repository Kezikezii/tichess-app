// The chess judgement: what is in danger, why a move is good, how bad a mistake
// was, and how each bot picks its move. No screen code in here, so all of it can
// be checked with: node test/logic.test.mjs

import { Chess } from "../vendor/chess.js";
import { BOT_ROSTER, OPENINGS, PIECE_VALUE } from "./data.js";

export const PIECE_WORD = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const worth = (type) => (type === "k" ? 100 : PIECE_VALUE[type] || 0);
const other = (c) => (c === "w" ? "b" : "w");

export const moveUci = (m) => m.from + m.to + (m.promotion || "");

export function tryMove(game, move) {
  try {
    if (typeof move === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) {
      return game.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
    }
    return game.move(move);
  } catch {
    return null;
  }
}

export function sanOf(fen, uci) {
  const m = tryMove(new Chess(fen), uci);
  return m ? m.san : uci;
}

// ------------------------------------------------------------- danger

// The same position with `color` to move.
export function withTurn(game, color) {
  if (game.turn() === color) return new Chess(game.fen());
  const parts = game.fen().split(" ");
  parts[1] = color;
  parts[3] = "-";
  return new Chess(parts.join(" "));
}

function cheapestCapture(game, sq) {
  return game.moves({ verbose: true })
    .filter((m) => m.to === sq && m.captured && m.captured !== "k")
    .sort((a, b) => worth(a.piece) - worth(b.piece))[0] || null;
}

// Plays out the captures on one square, cheapest piece first, and says how much
// the side to move comes out ahead. Counting "is it defended" is not enough: a
// queen attacked by a pawn is lost even when defended, and a knight guarded by a
// pawn is perfectly safe from a queen.
export function captureGain(game, sq) {
  const m = cheapestCapture(game, sq);
  if (!m) return 0;
  game.move({ from: m.from, to: m.to, promotion: m.promotion });
  const gain = worth(m.captured) - Math.max(0, captureGain(game, sq));
  game.undo();
  return gain;
}

// Pieces of `color` that the other side can win right now, and with what.
// Pawns are left out unless asked for: an attacked pawn is normal in the centre.
export function inDanger(game, color, { pawns = false } = {}) {
  const enemy = withTurn(game, other(color));
  const out = [];
  for (const row of game.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== color || cell.type === "k") continue;
      if (cell.type === "p" && !pawns) continue;
      if (!game.isAttacked(cell.square, other(color))) continue;
      if (captureGain(enemy, cell.square) <= 0) continue;
      out.push({ square: cell.square, type: cell.type, from: cheapestCapture(enemy, cell.square).from });
    }
  }
  return out;
}

// ------------------------------------------------------------- words

const an = (word) => (/^[aeiou]/.test(word) ? "an " : "a ") + word;

// Plain words for why a move is worth playing, built only from things that are
// actually true on the board.
export function purposeOf(fen, uci, most = 2) {
  const before = new Chess(fen);
  const g = new Chess(fen);
  const mv = tryMove(g, uci);
  if (!mv) return "";
  if (g.isCheckmate()) return "it is checkmate";
  const me = mv.color;
  const reasons = [];

  if (mv.promotion) reasons.push("your pawn becomes " + an(PIECE_WORD[mv.promotion]));
  if (mv.captured) {
    const net = worth(mv.captured) - Math.max(0, captureGain(g, mv.to));
    const victim = an(PIECE_WORD[mv.captured]);
    reasons.push(net > 0 ? "it wins " + (net >= worth(mv.captured) ? victim : "material") : (net === 0 ? "it trades off " : "it takes ") + victim);
  }
  if (g.isCheck()) reasons.push("it checks their king, so they have to deal with that first");
  const stopped = mateStopped(before, g, me);
  if (stopped) reasons.unshift(`it stops them playing ${stopped}, which would be checkmate`);

  if (!mv.captured && inDanger(before, me).some((d) => d.square === mv.from) &&
      !inDanger(g, me).some((d) => d.square === mv.to)) {
    reasons.push("it gets your " + PIECE_WORD[mv.piece] + " out of danger");
  }
  // Something of yours that could be taken before, and now cannot.
  const kept = inDanger(before, me).find((d) => d.square !== mv.from && !inDanger(g, me).some((x) => x.square === d.square));
  if (kept) reasons.push(`it keeps your ${PIECE_WORD[kept.type]} on ${kept.square} safe`);
  // A threat is something you could win next turn that you could not win before.
  if (!g.isCheck() && !before.isCheck()) {
    const old = new Set(inDanger(before, other(me)).map((d) => d.square));
    const fresh = inDanger(g, other(me)).filter((d) => !old.has(d.square));
    if (fresh.length > 1) reasons.push(`it attacks two things at once, their ${PIECE_WORD[fresh[0].type]} and their ${PIECE_WORD[fresh[1].type]}`);
    else if (fresh.length) reasons.push("it threatens to take their " + PIECE_WORD[fresh[0].type]);
  }
  if (reasons.length < most) reasons.push(...positionalReasons(before, g, mv));

  if (!reasons.length) return NO_REASON;
  const said = reasons.slice(0, most);
  return said.length > 2 ? said.slice(0, -1).join(", ") + ", and " + said[said.length - 1] : said.join(", and ");
}

// Said only when nothing below applies. Better to admit it than to dress it up.
export const sentence = (text) => text[0].toUpperCase() + text.slice(1);
export const NO_REASON = "it simply avoids making anything worse";

function mateStopped(before, g, me) {
  if (before.isCheck() || g.isCheck()) return null;
  const mates = (game) => withTurn(game, other(me)).moves().filter((m) => m.endsWith("#"));
  const was = mates(before);
  return was.length && !mates(g).length ? was[0].replace("#", "") : null;
}

const NEAR = (a, b) => Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a[1] - b[1]));
const listSquares = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " and " + l[l.length - 1] : l[0]);

// What a quiet move is for. Every line checks the board before and after, and
// says what the change is good for, most useful first.
function positionalReasons(before, g, mv) {
  const me = mv.color, foe = other(me);
  const out = [];
  const word = PIECE_WORD[mv.piece];
  const home = me === "w" ? "1" : "8";
  const cells = g.board().flat().filter(Boolean);
  const mine = cells.filter((c) => c.color === me), theirs = cells.filter((c) => c.color === foe);
  const king = mine.find((c) => c.type === "k").square;
  const covers = (game, from, sq) => game.attackers(sq, me).includes(from);
  const queens = cells.some((c) => c.type === "q");
  const reach = (game, sq) => withTurn(game, me).moves({ square: sq }).length;
  const calm = !g.isCheck() && !before.isCheck();
  const safe = captureGain(withTurn(g, foe), mv.to) <= 0;
  const castled = /[kq]/.test(mv.flags);

  if (castled) out.push("it moves your king out of the middle, where it is easiest to attack, and brings your rook into play");

  // Pinning: take their piece off, and see whether something bigger is behind it.
  if ("brq".includes(mv.piece) && safe) {
    for (const t of theirs) {
      if (t.type === "k" || t.type === "p" || !covers(g, mv.to, t.square)) continue;
      const x = new Chess(g.fen());
      x.remove(t.square);
      const big = theirs.find((c) => c.square !== t.square && worth(c.type) > Math.max(worth(t.type), worth(mv.piece)) && !covers(g, mv.to, c.square) && x.attackers(c.square, me).includes(mv.to));
      if (big) { 
        out.push(`it pins their ${PIECE_WORD[t.type]} on ${t.square}, ` + (big.type === "k" ? "so it is stuck there shielding the king" : `because moving it would lose the ${PIECE_WORD[big.type]} behind it`));
        break;
      }
    }
  }

  // Getting a piece off the back row, and what it does from there.
  const centre = ["d4", "e4", "d5", "e5"].filter((sq) => sq !== mv.to && covers(g, mv.to, sq) && !covers(before, mv.from, sq));
  const developed = "nb".includes(mv.piece) && mv.from[1] === home && mv.to[1] !== home;
  if (developed) {
    out.push(`it brings your ${word} into the game` + (centre.length ? `, where it helps control ${listSquares(centre)} in the centre` : ""));
  }

  // Room to castle that was not there before.
  const canCastle = (game) => withTurn(game, me).moves({ verbose: true }).some((m) => /[kq]/.test(m.flags));
  const cleared = !castled && calm && !canCastle(before) && canCastle(g);
  if (cleared) out.push("it clears the way for your king to castle to safety");

  if (mv.piece === "p") {
    const ahead = (sq, c) => (c === "w" ? sq[1] > mv.to[1] : sq[1] < mv.to[1]);
    const free = !theirs.some((c) => c.type === "p" && Math.abs(c.square.charCodeAt(0) - mv.to.charCodeAt(0)) <= 1 && ahead(c.square, me));
    const left = me === "w" ? 8 - mv.to[1] : mv.to[1] - 1;
    if (free && left <= 4) out.push(`it pushes a pawn that no enemy pawn can stop, now ${left} step${left > 1 ? "s" : ""} from becoming a queen`);
    if (/^[de][45]$/.test(mv.to)) out.push("it takes space in the centre, which gives your pieces more room");

    // Squares this pawn now guards, that one of their pieces could have used.
    if (calm) {
      const visits = withTurn(before, foe).moves({ verbose: true }).filter((m) => "nbq".includes(m.piece) && !m.captured && covers(g, mv.to, m.to) && !before.attackers(m.to, me).some((a) => before.get(a).type === "p"));
      const near = visits.find((m) => (me === "w" ? m.to[1] <= 5 : m.to[1] >= 4));
      if (near) out.push(`it stops their ${PIECE_WORD[near.piece]} settling on ${near.to}`);
    }
    // A way out for a king boxed in on the back row.
    if (king[1] === home && "abgh".includes(king[0]) && NEAR(king, mv.from) === 1 && calm) {
      const exits = (game) => withTurn(game, me).moves({ square: king, verbose: true }).filter((m) => m.to[1] !== home).length;
      if (!exits(before) && exits(g)) out.push("it gives your king an escape square, so a check on the back row is not checkmate");
    }
  }

  // Lines opened for the pieces behind.
  if (calm && !castled) {
    for (const c of mine) {
      if (!"bqr".includes(c.type) || c.square === mv.to) continue;
      const was = reach(before, c.square), now = reach(g, c.square);
      if (now - was >= 3 || (c.type === "b" && was === 0 && now > 0)) {
        out.push(`it opens the way for your ${PIECE_WORD[c.type]} on ${c.square}, which can now go to ${now} square${now > 1 ? "s" : ""} instead of ${was}`);
        break;
      }
    }
  }

  if (mv.piece === "r" || castled) {
    const rook = castled ? (mv.flags.includes("k") ? "f" : "d") + home : mv.to;
    const pawns = cells.filter((c) => c.type === "p" && c.square[0] === rook[0]);
    if (castled || mv.from[0] !== mv.to[0]) {
      if (!pawns.length) out.push(`it puts your rook on the ${rook[0]} file, which has no pawns, so it can reach into their side`);
      else if (!pawns.some((c) => c.color === me)) out.push(`it lines your rook up against their pawn on ${pawns[0].square}, with none of your own pawns in the way`);
    }
    if (mv.to[1] === (me === "w" ? "7" : "2") && safe) out.push("it gets your rook in behind their pawns");
  }

  // Backing up something they are already attacking.
  const guarded = mine.filter((c) => c.square !== mv.to && c.type !== "k" && covers(g, mv.to, c.square) && !covers(before, mv.from, c.square) && g.isAttacked(c.square, foe))
    .sort((a, b) => worth(b.type) - worth(a.type))[0];
  if (guarded) out.push(`it gives your ${PIECE_WORD[guarded.type]} on ${guarded.square} another defender, which matters because it is being attacked`);

  if (safe && mv.piece !== "k") {
    const hit = theirs.filter((c) => c.type !== "k" && covers(g, mv.to, c.square) && !covers(before, mv.from, c.square))
      .sort((a, b) => worth(b.type) - worth(a.type))[0];
    if (hit) out.push(`it puts pressure on their ${PIECE_WORD[hit.type]} on ${hit.square}, so they have to keep it guarded`);
  }

  if (mv.piece === "k" && !castled) {
    const middle = (sq) => Math.min(...["d4", "e4", "d5", "e5"].map((c) => NEAR(sq, c)));
    if (!queens && middle(mv.to) < middle(mv.from)) out.push("it brings your king towards the middle, where it is a strong piece now that the queens are gone");
    else if (calm) {
      // Checks they had before that the new square avoids.
      const checks = (game) => withTurn(game, foe).moves().filter((m) => /[+#]$/.test(m)).length;
      const was = checks(before), now = checks(g);
      if (was > now) out.push(now ? "it moves your king where they have fewer ways to check it" : "it moves your king where they cannot check it next move");
    }
  }

  if (!developed && centre.length && mv.piece !== "k") {
    out.push(`it helps control ${listSquares(centre)} in the centre, where most of the fighting happens`);
  }
  if (calm && "nbrq".includes(mv.piece) && !developed) {
    const was = reach(before, mv.from), now = reach(g, mv.to);
    if (now >= was + 2) out.push(`it gives your ${word} more to do, with ${now} squares to go to instead of ${was}`);
  }
  if (mv.piece === "p") {
    const chain = mine.find((c) => c.type === "p" && covers(g, mv.to, c.square) && !covers(before, mv.from, c.square));
    if (chain) out.push(`it protects your pawn on ${chain.square} with another pawn, the cheapest defender there is`);
    const gain = NEAR(mv.from, mv.to);
    if (!out.length && !mv.captured) out.push(`it gains ${gain > 1 ? "two rows" : "a row"} of space on that side, which leaves their pieces less room`);
  }
  if (mv.piece !== "p") {
    const front = foe === "w" ? 1 : -1;
    const runner = theirs.find((c) => c.type === "p" && c.square[0] === mv.to[0] && +c.square[1] + front === +mv.to[1]);
    if (runner && safe) out.push(`it stands in front of their pawn on ${runner.square}, so that pawn cannot move forward`);
  }
  if (!out.length) {
    const held = mine.filter((c) => c.square !== mv.to && c.type !== "k" && covers(g, mv.to, c.square) && !covers(before, mv.from, c.square))
      .sort((a, b) => worth(b.type) - worth(a.type))[0];
    if (held) out.push(`it protects your ${PIECE_WORD[held.type]} on ${held.square}, in case they attack it later`);
  }
  // Clearing out so that another piece can use the square.
  if (!out.length && !mv.captured) {
    const user = mine.find((c) => c.square !== mv.to && c.type !== "p" && c.type !== "k" && covers(g, c.square, mv.from));
    if (user) out.push(`it frees ${mv.from} for your ${PIECE_WORD[user.type]}`);
  }
  return out;
}

// The same sentence seen from the other side of the board.
export function swapSides(text) {
  const map = { your: "their", their: "your", they: "you", them: "you" };
  return text.replace(/\b(your|their|they|them)\b/g, (w) => map[w]);
}

export function explainMove(m) {
  const piece = PIECE_WORD[m.piece];
  if (m.flags.includes("k") || m.flags.includes("q")) return `Castle: king from ${m.from} to ${m.to}`;
  if (m.promotion) return `Pawn from ${m.from} to ${m.to}, becoming ${an(PIECE_WORD[m.promotion])}`;
  const cap = piece[0].toUpperCase() + piece.slice(1);
  if (m.captured) return `${cap} on ${m.from} takes the ${PIECE_WORD[m.captured]} on ${m.to}`;
  return `${cap} from ${m.from} to ${m.to}`;
}

// ------------------------------------------------------------- grading

// Being 15 points up instead of 20 is not a blunder, so scores stop counting
// once a side is completely winning.
const clamp = (score) => Math.max(-1000, Math.min(1000, score));
export const lossBetween = (best, played) => Math.max(0, clamp(best) - clamp(played));

export const MOVE_TAGS = {
  brilliant: { symbol: "!!", label: "Brilliant" },
  great: { symbol: "!", label: "Great move" },
  best: { symbol: "\u2605", label: "Best move" },
  excellent: { symbol: "\u2713", label: "Excellent" },
  good: { symbol: "\u2713", label: "Good" },
  book: { symbol: "B", label: "Book move" },
  inaccuracy: { symbol: "?!", label: "Inaccuracy" },
  mistake: { symbol: "?", label: "Mistake" },
  blunder: { symbol: "??", label: "Blunder" },
};

// "Brilliant" and "Great" follow sensible rules of our own; the exact rules on
// the big sites are not public.
export function tagMove({ loss, isBest, gap = 0, book = false, sacrifice = false, score = 0 }) {
  if (book) return "book";
  if (isBest) {
    if (sacrifice && score > 80) return "brilliant";
    return gap >= 150 ? "great" : "best";
  }
  if (loss <= 40) return "excellent";
  if (loss <= 90) return "good";
  if (loss <= 180) return "inaccuracy";
  if (loss <= 350) return "mistake";
  return "blunder";
}

export function isSacrifice(gameAfter, move) {
  if (worth(move.piece) < 3) return false;
  return captureGain(gameAfter, move.to) - (move.captured ? worth(move.captured) : 0) >= 2;
}

export function isBookMove(sans) {
  return sans.length > 0 && OPENINGS.some((op) => sans.length <= op.moves.length && sans.every((s, i) => s === op.moves[i]));
}

const winChance = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(cp))) - 1);

// How close one move came to the best one, out of 100.
export function moveAccuracy(best, played) {
  const drop = Math.max(0, winChance(best) - winChance(played));
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}

export function fmtScore(cp) {
  if (Math.abs(cp) > 90000) return (cp > 0 ? "Mate in " : "Mated in ") + Math.max(1, Math.round((100000 - Math.abs(cp)) / 100));
  return (cp > 0 ? "+" : "") + (cp / 100).toFixed(1);
}

// ------------------------------------------------------------- bots

// depth: how far it looks. pool: how many of the engine's moves it picks
// between. temp: how flat that choice is, in centipawns. A big pool and a flat
// choice gives ordinary-looking moves that happen to be bad, which is what a
// real beginner plays. Checked by playing the bots against each other.
const BOT_TABLE = {
  250:  { depth: 1,  pool: 10, temp: 320, random: 0.08 },
  400:  { depth: 2,  pool: 8,  temp: 220, random: 0.05 },
  600:  { depth: 2,  pool: 8,  temp: 190, random: 0.04 },
  800:  { depth: 3,  pool: 6,  temp: 160, random: 0.03 },
  1000: { depth: 3,  pool: 5,  temp: 120, random: 0.02 },
  1200: { depth: 4,  pool: 4,  temp: 90,  random: 0.01 },
  1400: { depth: 5,  pool: 3,  temp: 70,  random: 0.005 },
  1600: { depth: 7,  pool: 3,  temp: 50,  random: 0 },
  1800: { depth: 9,  pool: 3,  temp: 38,  random: 0 },
  2000: { depth: 11, pool: 3,  temp: 28,  random: 0 },
  2200: { depth: 13, pool: 2,  temp: 22,  random: 0 },
  2500: { depth: 15, pool: 2,  temp: 16,  random: 0 },
  2800: { depth: 16, pool: 2,  temp: 12,  random: 0 },
  3200: { depth: 18, pool: 1,  temp: 1,   random: 0 },
};

// Ratings between two bots blend the two, so every step on the slider is real.
export function botConfig(elo) {
  const steps = Object.keys(BOT_TABLE).map(Number);
  const lo = steps.filter((e) => e <= elo).pop() ?? steps[0];
  const hi = steps.find((e) => e >= elo) ?? steps[steps.length - 1];
  const t = hi === lo ? 0 : (elo - lo) / (hi - lo);
  const mix = (k) => BOT_TABLE[lo][k] + (BOT_TABLE[hi][k] - BOT_TABLE[lo][k]) * t;
  return { depth: Math.round(mix("depth")), pool: Math.round(mix("pool")), temp: mix("temp"), random: mix("random") };
}

export function nearestBot(elo) {
  return BOT_ROSTER.reduce((best, b) => (Math.abs(b.elo - elo) < Math.abs(best.elo - elo) ? b : best));
}

export function pickMove(engineMoves, cfg, game) {
  const all = game.moves({ verbose: true });
  if (!all.length) return null;
  const legal = new Map(all.map((m) => [moveUci(m), m]));
  const anyMove = () => all[Math.floor(Math.random() * all.length)];
  if (Math.random() < cfg.random) return anyMove();

  const pool = engineMoves.filter((m) => legal.has(m.uci)).sort((a, b) => b.score - a.score).slice(0, cfg.pool);
  if (!pool.length) return anyMove();
  const weights = pool.map((m) => Math.exp((m.score - pool[0].score) / cfg.temp));
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return legal.get(pool[i].uci);
  }
  return legal.get(pool[0].uci);
}
