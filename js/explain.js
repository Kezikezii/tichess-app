// Turns the engine's lines into a lesson: what your move allowed, what the
// better move does, and one thing to remember. Everything said here is read off
// the board by playing the line out, never guessed.

import { Chess } from "../vendor/chess.js";
import { PIECE_VALUE } from "./data.js";
import { NO_REASON, sentence, PIECE_WORD, captureGain, inDanger, moveUci, purposeOf, swapSides, tryMove } from "./logic.js";

const other = (c) => (c === "w" ? "b" : "w");
const COUNT = ["", "a", "two", "three", "four", "five", "six", "seven", "eight"];

// ["p","q","p"] becomes "a queen and two pawns".
export function pieceList(types) {
  const parts = ["q", "r", "b", "n", "p"].filter((t) => types.includes(t)).map((t) => {
    const n = types.filter((x) => x === t).length;
    return `${COUNT[n]} ${PIECE_WORD[t]}${n > 1 ? "s" : ""}`;
  });
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0] || "";
}

const total = (types) => types.reduce((n, t) => n + PIECE_VALUE[t], 0);

// Plays a line and stops as soon as its result is settled: the shortest run of
// moves that ends calm, with nothing hanging, and with the material it will
// finally have. Stopping in the middle of a trade would count pieces wrongly.
export function playLine(fen, ucis, { min = 1, max = 10, me = fen.split(" ")[1] } = {}) {
  const g = new Chess(fen);
  const steps = [];
  let balance = 0;
  for (const uci of ucis.slice(0, max)) {
    const mv = tryMove(g, uci);
    if (!mv) break;
    const gain = (mv.captured ? PIECE_VALUE[mv.captured] : 0) + (mv.promotion ? PIECE_VALUE[mv.promotion] - 1 : 0);
    balance += mv.color === me ? gain : -gain;
    const calm = g.isGameOver() || (!g.isCheck() && !inDanger(g, other(g.turn()), { pawns: true }).length);
    steps.push({ mv, uci, fen: g.fen(), balance, calm, mate: g.isCheckmate() });
  }
  const lastCalm = steps.map((s) => s.calm).lastIndexOf(true);
  let end = lastCalm < 0 ? Math.min(steps.length, 5)
    : steps.findIndex((s, i) => s.calm && s.balance === steps[lastCalm].balance && (i + 1 >= min || i === lastCalm)) + 1;
  end = Math.min(steps.length, Math.max(min, end));
  const shown = steps.slice(0, end);
  const last = shown[shown.length - 1];
  const taken = (c) => shown.filter((s) => s.mv.color === c && s.mv.captured).map((s) => s.mv.captured);
  return {
    steps: shown, settled: !!last && last.calm, mate: !!last && last.mate,
    won: taken(me), lost: taken(other(me)), net: last ? last.balance : 0,
    newQueen: shown.some((s) => s.mv.promotion && s.mv.color === me),
    theirQueen: shown.some((s) => s.mv.promotion && s.mv.color !== me),
  };
}

// Says nothing when the count and the engine disagree. That happens when a line
// stops before its point, and a wrong lesson is worse than a short one.
function materialWords({ settled, won, lost, net, theirQueen, newQueen }, score) {
  if (!settled || Math.abs(score) > 90000 || (net > 0 && score < 0) || (net < 0 && score > 0)) return "";
  const extra = (theirQueen ? " Their pawn also gets promoted." : "") + (newQueen ? " Your pawn also gets promoted." : "");
  if (!won.length && !lost.length) return extra.trim();
  const w = total(won), l = total(lost);
  if (!lost.length) return `You win ${pieceList(won)}.` + extra;
  if (!won.length) return `You lose ${pieceList(lost)} and get nothing back.` + extra;
  if (w === l) return `You swap ${pieceList(lost)} for ${pieceList(won)}, which is even.` + extra;
  return (l > w ? `You lose ${pieceList(lost)} and only get ${pieceList(won)} back.`
    : `You give ${pieceList(lost)} and win ${pieceList(won)}.`) + extra;
}

// The first half of a reason, for a second mention where the full one is too much.
const brief = (text) => text.split(/, (?:so|where|which|because|in case) /)[0];

const mateIn = (score) => Math.max(1, Math.round((100000 - Math.abs(score)) / 100));

// score is from the point of view of the player being spoken to.
export function standing(score) {
  if (score > 90000) return "winning by checkmate";
  if (score < -90000) return "getting checkmated";
  const s = Math.abs(score);
  if (s < 60) return "about equal";
  const side = score > 0 ? ["a little ahead", "clearly ahead", "winning"] : ["a little behind", "clearly behind", "losing"];
  return side[s < 150 ? 0 : s < 400 ? 1 : 2];
}

function standingChange(before, after) {
  const a = standing(before), b = standing(after);
  if (a !== b) return `You went from ${a} to ${b}.`;
  const pts = (s) => (Math.abs(s) / 100).toFixed(1);
  return `You are still ${b}, but it went from ${pts(before)} to ${pts(after)} points${before < 0 ? " behind" : " ahead"}.`;
}

// What exactly went wrong, and the habit that would have caught it.
function blame(g0, mv, after, bad, good, grade) {
  const me = mv.color;
  // A mate many moves away is no use as a lesson, so those fall through to
  // whatever went wrong that you could have seen.
  if (grade.score < -90000 && mateIn(grade.score) <= 4) {
    const n = mateIn(grade.score);
    return [`It lets them checkmate you${n > 1 ? ` in ${n} moves` : " on the next move"}.`, "Before you move, look at every check they could give you."];
  }
  if (grade.bestScore > 90000 && mateIn(grade.bestScore) <= 4) return ["You had a forced checkmate here and missed it.", "Look at every check you can give before anything else."];

  const reply = bad.steps[1] && bad.steps[1].mv;
  // A lost pawn is not the story when far more than a pawn went wrong.
  if (reply && reply.captured && !(reply.captured === "p" && grade.loss > 250)) {
    const word = PIECE_WORD[reply.captured];
    const loose = inDanger(after, me, { pawns: true }).some((d) => d.square === reply.to);
    if (loose && reply.to === mv.to) {
      return [`Your ${word} landed on a square where their ${PIECE_WORD[reply.piece]} can take it.`, "Before you let go of a piece, ask what can take it there."];
    }
    if (loose && inDanger(g0, me, { pawns: true }).some((d) => d.square === reply.to)) {
      return [`Your ${word} on ${reply.to} was already under attack, and this move did not save it.`, "At the start of each turn, ask what their last move is attacking."];
    }
    if (loose) return [`This move left your ${word} on ${reply.to} open, and they can take it.`, "Before moving a piece, ask what it was protecting or blocking."];
  }
  if (reply) {
    // Only worth naming if the line goes on to win one of them.
    const falls = (d) => bad.steps.slice(2).some((s) => s.mv.color !== me && s.mv.captured && s.mv.to === d.square);
    const hit = inDanger(new Chess(bad.steps[1].fen), me).sort((a, b) => falls(b) - falls(a));
    if (hit.length && !falls(hit[0])) hit.length = 0;
    if (hit.length > 1) {
      return [`After their reply, more than one of your pieces is under attack, like the ${PIECE_WORD[hit[0].type]} on ${hit[0].square} and the ${PIECE_WORD[hit[1].type]} on ${hit[1].square}. It is hard to save both.`, "Watch for moves that leave two of your pieces attacked at once."];
    }
    if (hit.length && bad.settled && bad.net < 0) {
      return [`Their reply attacks your ${PIECE_WORD[hit[0].type]} on ${hit[0].square}.`, "Ask what their best answer is before you play your move."];
    }
  }
  if (good.settled && good.net >= 1 && good.net > bad.net && grade.bestScore > 0) {
    return [good.lost.length ? "You missed a chance to win material." : `You missed a chance to win ${pieceList(good.won)}.`, "On every turn look at checks, captures and threats first."];
  }
  if (bad.settled && bad.net < 0 && grade.score < 0) return ["It costs you material a few moves later.", "Follow the captures to the end before you start them."];
  const rights = (g) => ["k", "q"].some((side) => g.getCastlingRights(me)[side]);
  if (rights(g0) && !rights(after) && !/[kq]/.test(mv.flags)) {
    return ["You gave up the right to castle, so your king is stuck where it can be attacked.", "Castle early, before you move your king or rooks."];
  }
  return ["No piece is lost straight away. Your position gets worse bit by bit instead.", "When nothing can be taken, look for the piece doing the least and improve it."];
}

function betterWords(grade, good, bad) {
  const why = purposeOf(grade.fen, grade.bestUci);
  const out = [`${grade.bestSan} is better, because ${why}.`];
  if (grade.bestScore > 90000 && !good.mate) out.push(`It forces checkmate in ${mateIn(grade.bestScore)} moves.`);
  const [, their, mine] = good.steps;
  if (their && mine) {
    const next = brief(purposeOf(their.fen, mine.uci, 1));
    out.push(`If they answer ${their.mv.san}, you play ${mine.mv.san}` + (next === NO_REASON ? "." : `, because ${next}.`));
  }
  const words = materialWords(good, grade.bestScore);
  if (words) out.push(words);
  // Otherwise "you went from ... to ..." has already said it.
  if (grade.bestScore <= 90000 && grade.score < -90000) out.push(`You would be ${standing(grade.bestScore)}.`);
  return out.join(" ");
}

// grade needs: fen (before the move), uci, line (their best answer onwards),
// bestUci, bestLine (starting with the best move), score and bestScore.
export function lesson(grade) {
  const g0 = new Chess(grade.fen);
  const after = new Chess(grade.fen);
  const mv = tryMove(after, grade.uci);
  // Mates are shown to the end. Slow damage gets a longer line, so there is
  // something to see.
  const moves = [grade.uci, ...grade.line];
  let bad = playLine(grade.fen, moves, { min: grade.score < -90000 ? 10 : 2 });
  if (bad.net === 0 && !bad.mate) bad = playLine(grade.fen, moves, { min: 6 });
  const good = playLine(grade.fen, grade.bestLine, { min: grade.bestScore > 90000 ? 10 : 3 });

  // Their mistake is your chance, so it is told from your side.
  if (!grade.mine) {
    const reply = bad.steps[1];
    return {
      bad: { title: "Your chance", steps: bad.steps, text: reply
        ? `${grade.san} let you play ${reply.mv.san}, because ${purposeOf(bad.steps[0].fen, reply.uci, 3)}.` : `${grade.san} was a poor move.` },
      good: { title: "Better for them", steps: good.steps, text: `${grade.bestSan}, because ${swapSides(purposeOf(grade.fen, grade.bestUci, 3))}.` },
      tip: "",
    };
  }

  const [wrong, tip] = blame(g0, mv, after, bad, good, grade);
  const reply = bad.steps[1];
  const words = materialWords(bad, grade.score);
  const text = [wrong];
  if (reply) {
    const why = swapSides(purposeOf(bad.steps[0].fen, reply.uci));
    text.push(`Their best answer is ${reply.mv.san}` + (why === NO_REASON || (reply.mv.captured && words) ? "." : `, because ${why}.`));
  }
  if (words) text.push(words);
  if (Math.abs(grade.score) <= 90000 && grade.bestScore <= 90000) text.push(standingChange(grade.bestScore, grade.score));
  return {
    bad: { title: "What went wrong", steps: bad.steps, text: text.join(" ") },
    good: { title: "What to play instead", steps: good.steps, text: betterWords(grade, good, bad) },
    tip,
  };
}

// For a sound move: what it does, and what it is leading to.
export function ideaOf(grade) {
  const own = purposeOf(grade.fen, grade.uci);
  let text = sentence(grade.mine ? own : swapSides(own)) + ".";
  if (grade.mine && grade.line.length > 1) {
    const { steps } = playLine(grade.fen, [grade.uci, ...grade.line], { min: 3 });
    const [, their, next] = steps;
    if (next) {
      const why = brief(purposeOf(their.fen, next.uci, 1));
      text += ` If they answer ${their.mv.san}, your next idea is ${next.mv.san}` + (why === NO_REASON ? "." : `, because ${why}.`);
    }
  }
  return text;
}

// ---- what if they...

// The replies worth asking about after a move of yours: taking what you left
// there to be taken, and their best answer.
export function temptingReplies(grade) {
  const g = new Chess(grade.fen);
  const mv = tryMove(g, grade.uci);
  const open = new Set([mv.to, ...inDanger(g, mv.color, { pawns: true }).map((d) => d.square)]);
  const takes = g.moves({ verbose: true }).filter((m) => m.captured && open.has(m.to) && (!m.promotion || m.promotion === "q"))
    .sort((a, b) => (b.to === mv.to) - (a.to === mv.to) || PIECE_VALUE[b.captured] - PIECE_VALUE[a.captured]).map(moveUci);
  const best = grade.line[0];
  const list = takes.slice(0, takes.includes(best) || !best ? 3 : 2);
  if (best && !list.includes(best)) list.push(best);
  return list;
}

const between = (a, b, sq) => {
  const d = (x, y) => [y.charCodeAt(0) - x.charCodeAt(0), y[1] - x[1]];
  const [dx, dy] = d(a, b), [ex, ey] = d(a, sq);
  const n = Math.max(Math.abs(dx), Math.abs(dy)), k = Math.max(Math.abs(ex), Math.abs(ey));
  return (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)) && k > 0 && k < n && ex * n === dx * k && ey * n === dy * k;
};

// Why your answer works only now: their piece was in the way, or was guarding.
function unlocked(before, theirs, mine) {
  if (mine.to === theirs.to) return "";
  const piece = PIECE_WORD[theirs.piece];
  if ("bqr".includes(mine.piece) && between(mine.from, mine.to, theirs.from)) {
    return `Their ${piece} was blocking your ${PIECE_WORD[mine.piece]}. Now that it has left ${theirs.from}, the way to ${mine.to} is open.`;
  }
  const after = new Chess(theirs.after);
  if (before.attackers(mine.to, theirs.color).includes(theirs.from) && !after.attackers(mine.to, theirs.color).includes(theirs.to)) {
    return `Their ${piece} was guarding ${mine.to}. Now it is not.`;
  }
  return "";
}

// One reply of theirs, told from your side. fen is the position they move in,
// pv is your best answer onwards, score is from your point of view.
export function replyStory(fen, uci, pv, score) {
  const before = new Chess(fen);
  const g = new Chess(fen);
  const theirs = tryMove(g, uci);
  const me = other(theirs.color);
  const line = playLine(fen, [uci, ...pv], { min: score > 90000 ? 10 : 3, max: score > 90000 ? 10 : 8, me });
  const text = [];
  if (theirs.captured) text.push(`Their ${PIECE_WORD[theirs.piece]} takes your ${PIECE_WORD[theirs.captured]}.`);
  const answer = line.steps[1];
  const n = score > 90000 ? mateIn(score) : 0;
  if (answer) {
    const open = unlocked(before, theirs, answer.mv);
    if (open) text.push(open);
    const why = purposeOf(g.fen(), answer.uci, 1);
    text.push(`You play ${answer.mv.san}` + (answer.mate ? ", and it is checkmate." : n ? ` and force checkmate in ${n} moves.` : why === NO_REASON ? "." : `, because ${why}.`));
  }
  if (!n) {
    const words = materialWords(line, score);
    if (words) text.push(words);
    text.push(`You are ${standing(score)}.`);
  }
  const verb = theirs.captured ? `If ${PIECE_WORD[theirs.piece]} takes on ${theirs.to}` : `If they play ${theirs.san}`;
  return { title: verb, text: text.join(" "), steps: line.steps, base: fen, score };
}

// The words above those replies.
export function goodMoveWords(grade) {
  const g = new Chess(grade.fen);
  const mv = tryMove(g, grade.uci);
  const own = purposeOf(grade.fen, grade.uci);
  let text = sentence(own) + ".";
  if (captureGain(g, mv.to) > (mv.captured ? PIECE_VALUE[mv.captured] : 0)) {
    text = `It looks like they can just take your ${PIECE_WORD[mv.piece]}.`;
    const takes = (grade.tries || []).filter((t) => t.uci.slice(2, 4) === mv.to);
    if (takes.length && takes.every((t) => t.score > 90000)) text += takes.length > 1 ? " But every way of taking it ends in checkmate." : " But taking it ends in checkmate.";
    else if (takes.length && takes.every((t) => t.score > 150)) text += " But you come out ahead even if they do.";
  } else if (grade.tag === "brilliant" || grade.tag === "great") text += " No other move was nearly as good.";
  return text;
}

// In a checkmate, the squares next to the king that it cannot step to because
// they are covered. Lit up on the board, they show why it is mate.
export function coveredSquares(game) {
  if (!game.isCheckmate()) return [];
  const colour = game.turn();
  const king = game.board().flat().find((c) => c && c.type === "k" && c.color === colour).square;
  const g = new Chess(game.fen());
  g.remove(king);
  const out = [];
  for (let f = -1; f <= 1; f++) {
    for (let r = -1; r <= 1; r++) {
      const sq = String.fromCharCode(king.charCodeAt(0) + f) + (Number(king[1]) + r);
      if ((!f && !r) || !/^[a-h][1-8]$/.test(sq)) continue;
      const there = g.get(sq);
      if (!(there && there.color === colour) && g.isAttacked(sq, other(colour))) out.push(sq);
    }
  }
  return out;
}
