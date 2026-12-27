import { Chess } from "../vendor/chess.js";
import { Engine } from "./engine.js";
import { BoardView } from "./board.js";
import { BOT_ROSTER, OPENINGS, OPENING_DEVIATIONS, PIECE_VALUE, PUZZLES, PUZZLE_ALTS, ENDGAMES, SKILL_LADDER } from "./data.js";
import {
  PIECE_WORD, MOVE_TAGS, swapSides, moveUci, tryMove, sanOf, withTurn, inDanger, purposeOf, explainMove, lossBetween,
  tagMove, isSacrifice, isBookMove, moveAccuracy, fmtScore, botConfig, nearestBot, pickMove,
} from "./logic.js";
import { coveredSquares, goodMoveWords, ideaOf, lesson, replyStory, temptingReplies } from "./explain.js";
import { playMove, playIllegal, playGameEnd, playStart, playSample, setSound } from "./sound.js";
import { COURSE, OPENING_TALKS, STYLE, fitWords, openingWords, suitsYou, wrongWords } from "./lessons.js";
import { isSpeaking, prepare, say, setVoice, startVoice, stop as hush, voiceMode, voices } from "./voice.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const show = (el, on) => { el.style.display = on ? "" : "none"; };

const START_FEN = new Chess().fen();

// ---------------------------------------------------------------- saved data

const store = {
  get(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full */ }
  },
};
const KEY = {
  rating: "chesscoach.rating",
  progress: "chesscoach.progress",
  mistakes: "chessapp.mistakes.v1",
  settings: "tichess.settings",
  games: "tichess.games",
  current: "tichess.current",
};

const LOOKS = { volume: 80, tone: "soft", board: "green", accent: "green", backdrop: "warm", coords: true, dots: true, evalbar: true, voice: "all", pace: "normal", voiceName: "" };
const BAD = ["inaccuracy", "mistake", "blunder"];
const settings = {
  ...LOOKS,
  elo: 400, time: "900000,10000", side: "w", ranked: false,
  threats: true, arrows: true, preview: true, sound: true, free: false,
  ...store.get(KEY.settings, {}),
};
const saveSettings = () => store.set(KEY.settings, settings);

const progress = { puzzles: {}, endgames: {}, openings: {}, course: {}, games: [], ...store.get(KEY.progress, {}) };
const saveProgress = () => store.set(KEY.progress, progress);

let mistakes = store.get(KEY.mistakes, []);
const saveMistakes = () => store.set(KEY.mistakes, mistakes.slice(-200));

// Finished games, oldest first. Storage holds about 5 million characters in all,
// so games stop well short of that: they must never crowd out the rating.
const MAX_GAMES = 200;
const GAMES_ROOM = 3e6;
let games = store.get(KEY.games, []);
function saveGames() {
  games = games.slice(-MAX_GAMES);
  for (;;) {
    const text = JSON.stringify(games);
    try {
      if (text.length <= GAMES_ROOM) {
        localStorage.setItem(KEY.games, text);
        return;
      }
    } catch { /* full: make room below */ }
    // Old reviews go first, since they can be made again. Then old games.
    const old = games.slice(0, -1).filter((g) => g.review);
    if (old.length) old.slice(0, 5).forEach((g) => delete g.review);
    else if (games.length > 1) games.shift();
    else return;
  }
}

const loadRating = () => Number(store.get(KEY.rating, 400)) || 400;

// ---------------------------------------------------------------- state

// Everything that belongs to one game. resetGame() rebuilds all of it, so
// nothing can leak from a drill or a lesson into the game after it.
const freshGame = () => ({
  id: Date.now(),
  past: false,           // opened from the list of finished games
  game: new Chess(),
  startFen: START_FEN,
  playerColor: "w",
  opp: { name: "Bot", elo: 400 },
  ranked: false,
  rated: false,          // the ranked result has been counted
  startRating: 400,
  resigned: false,
  flagged: null,         // the colour that ran out of time
  ended: false,
  cardClosed: false,
  busy: false,
  lastMove: null,
  grades: [],            // one per move: { tag, bestSan, bestUci, loss, ... }
  pre: null,             // the engine's view of one position
  hintArrow: null,
  hoverMove: null,
  guideArrow: null,
  guideLabels: null,
  peek: null,            // set while "Show me what happens" is on the board
  guided: null,
  test: null,
  drill: null,
  talk: null,            // a lesson the coach is talking through: see talkGo
  endgame: null,
  branch: null,          // set while you replay a moment from a reviewed game
  what: null,            // a line being shown while looking back: { key, n, game, arrow }
  timeControl: null,
  clock: { w: 0, b: 0 },
  review: { ply: null, game: null, arrow: null },
  summary: null,
  coachNow: null,
});

const S = {
  gen: 0,                // goes up with every new game or takeback
  ...freshGame(),
  board: null,
  preview: null,
  engine: null,          // the coach: Stockfish 19
  bots: null,            // the engine the bots play with
  drillQueue: [],
  puzzle: null,
  puzzleBoard: null,
  puzzleReview: { ply: null, game: null, arrow: null },
  puzzleQueue: [],
  puzzlesSolved: 0,
  flash: null,
  watch: 0,              // goes up to stop a line that is playing
  lesson: null,
};

const isOver = () => S.game.isGameOver() || S.resigned || !!S.flagged;
// A ranked game in progress gets no help of any kind.
const blind = () => S.ranked && !isOver();
// While trying the other side's moves you move their pieces, but you are still you.
const exploring = () => !!(S.branch && S.branch.explore);
const myColor = () => (exploring() ? (S.playerColor === "w" ? "b" : "w") : S.playerColor);
const myTurn = () => S.game.turn() === S.playerColor;
// Learning something on the board, not playing a game.
const inLesson = () => !!(S.drill || S.test || S.talk);
const inTactics = () => document.body.classList.contains("tactics");

function stopThinking() {
  hush();
  S.gen++;
  S.engine.stop();
  S.bots.stop();
}

function resetGame({ fen = START_FEN, color, opp, clock = false, ...rest }) {
  showMenu(false);
  stopThinking();
  closePromotion();
  disarmResign();
  S.flash = null;
  Object.assign(S, freshGame(), rest, { startFen: fen, game: new Chess(fen), playerColor: color });
  if (opp) S.opp = opp;
  S.board.selected = null;
  S.board.legal = [];
  S.board.setFlipped(color === "b");
  hideGuide();
  if (clock) {
    const [base, inc] = settings.time.split(",").map(Number);
    if (base) {
      S.timeControl = { base, inc };
      S.clock = { w: base, b: base };
    }
  }
  setEval(0);
  resetPreview();
  S.engine.newGame();
  S.bots.newGame();
  renderGames();
  keepCurrent();
  return S.gen;
}

// Walking out of a ranked game would dodge the loss, so finish or resign first.
function canLeave() {
  if (!blind() || S.game.history().length < 2) return true;
  switchTab("play");
  flash("Finish or resign your ranked game first.");
  return false;
}

function flash(text) {
  S.flash = text;
  renderStatus();
  setTimeout(() => { if (S.flash === text) { S.flash = null; renderStatus(); } }, 3500);
}

// ---------------------------------------------------------------- drawing

function kingSquare(game) {
  for (const row of game.board()) {
    for (const c of row) if (c && c.type === "k" && c.color === game.turn()) return c.square;
  }
  return null;
}
const checkSquare = (g) => (g.isCheck() ? kingSquare(g) : null);

// The badge for one move, the same one the move list shows.
function badgeFor(ply) {
  const grade = S.grades[ply];
  return grade && grade.tag && !blind() ? { tag: grade.tag, ...MOVE_TAGS[grade.tag] } : null;
}

// Board only, so hovering a move in the list never rebuilds the list itself.
function drawBoard() {
  const hover = S.hoverMove && !blind() ? [{ ...S.hoverMove, color: "#b48ce8", width: 0.13 }] : [];

  if (S.review.ply !== null && S.what) {
    const a = S.what.arrow;
    S.board.render(S.what.game, {
      lastMove: a, checkSquare: checkSquare(S.what.game), hanging: coveredSquares(S.what.game),
      arrows: a ? [{ ...a, color: a.mine ? "#81b64c" : "#e2483d", width: 0.14, opacity: 0.8 }] : [],
    });
    return;
  }
  if (S.review.ply !== null) {
    // The move on show is already marked, so its hover arrow would only cover it.
    const shown = S.review.arrow || {};
    const arrows = hover.filter((h) => h.from !== shown.from || h.to !== shown.to);
    const grade = S.grades[S.review.ply];
    // Looking back at a poor move shows what should have been played instead.
    if (grade && grade.bestUci && BAD.includes(grade.tag) && !blind()) {
      arrows.push({ from: grade.bestUci.slice(0, 2), to: grade.bestUci.slice(2, 4), color: "#81b64c", width: 0.16 });
    }
    // Red arrows: the ways they could take what you left there.
    if (grade && grade.mine && !BAD.includes(grade.tag)) {
      for (const t of grade.tries || []) {
        if (S.review.game.get(t.uci.slice(2, 4))) arrows.push({ from: t.uci.slice(0, 2), to: t.uci.slice(2, 4), color: "#e2483d", width: 0.1, opacity: 0.75 });
      }
    }
    S.board.render(S.review.game, { lastMove: S.review.arrow, checkSquare: checkSquare(S.review.game), arrows, grade: badgeFor(S.review.ply) });
    return;
  }

  const g = S.game;
  const help = !blind() && !isOver() && !exploring() && !inLesson();
  let hanging = [], loose = [];
  const arrows = [...hover];
  if (help && settings.threats && myTurn()) {
    hanging = inDanger(g, S.playerColor);
    loose = inDanger(g, S.playerColor === "w" ? "b" : "w", { pawns: true });
    for (const d of hanging) arrows.push({ from: d.from, to: d.square, color: "#e2483d", width: 0.1, opacity: 0.75 });
  }
  if (!blind() && settings.arrows && S.board.selected) {
    for (const to of S.board.legal) arrows.push({ from: S.board.selected, to, color: "#5f8f33", width: 0.08, opacity: 0.45 });
  }
  if (S.hintArrow && !blind()) arrows.push({ color: "#3aa0e8", width: 0.17, ...S.hintArrow });
  if (S.guideArrow && !blind()) arrows.push({ ...S.guideArrow, color: "#f0c23c", width: 0.19 });

  if (S.talk) arrows.push(...talkArrows());

  S.board.render(g, {
    lastMove: S.lastMove,
    grade: isOver() ? badgeFor(g.history().length - 1) : null,
    checkSquare: checkSquare(g),
    hanging: exploring() ? coveredSquares(g) : hanging.map((d) => d.square),
    loose: loose.map((d) => d.square),
    arrows,
    labels: blind() ? null : S.talk ? S.talk.steps[S.talk.at].names : S.guideLabels,
  });
}

function render() {
  document.body.classList.toggle("blind", blind());
  document.body.classList.toggle("reviewing", !!S.summary || !!S.branch);
  document.body.classList.toggle("branch", !!S.branch);
  drawBoard();
  fillMoveList($("#moveList"), "game");
  renderReviewBar("game");
  renderStatus();
  renderPlayers();
  renderCoachButtons();
  renderGameOver();
}

function renderStatus() {
  const g = S.game;
  let text;
  if (S.flash) text = S.flash;
  else if (S.what) text = S.what.caption || "Showing what would happen.";
  else if (S.talk && S.review.ply === null) text = S.talk.asking ? "Your turn. Move a piece." : S.talk.auto ? "Listen and watch." : "Paused.";
  else if (S.review.ply !== null) text = "Looking back. The game has not moved.";
  else if (exploring()) {
    text = isOver() ? (S.game.isCheckmate() ? "Checkmate. The red squares are covered." : "It is a draw.")
      : myTurn() ? `Move any ${S.playerColor === "w" ? "white" : "black"} piece.` : "Finding your best answer.";
  }
  else if (isOver()) text = gameOverInfo().title + ". " + gameOverInfo().sub + ".";
  else if (S.peek) text = "This is just a preview.";
  else if (!myTurn()) text = S.guided || S.test ? "Their move." : S.opp.name + " is thinking.";
  else {
    text = g.isCheck() ? "You are in check." : "Your move.";
    if (!blind() && settings.threats && !inLesson()) {
      const n = inDanger(g, S.playerColor).length;
      if (n) text += n === 1 ? " One of your pieces is in danger." : ` ${n} of your pieces are in danger.`;
    }
  }
  $("#statusLine").textContent = text;
  $("#statusLine").classList.toggle("flash", !!S.flash);
}

// White's advantage, whoever is to move.
function setEval(whiteScore) {
  const pct = Math.abs(whiteScore) > 90000 ? (whiteScore > 0 ? 100 : 0)
    : 50 + 47 * (2 / (1 + Math.exp(-whiteScore / 320)) - 1);
  $("#evalFill").style.setProperty("--fill", pct + "%");
  $("#evalBar").classList.toggle("flipped", S.board.flipped);
  $("#evalBar").title = "White is " + fmtScore(whiteScore);
}

// ---------------------------------------------------------------- players and clocks

function renderPlayers() {
  const you = myColor();
  const opp = you === "w" ? "b" : "w";
  $("#clockRow").classList.toggle("no-clock", !S.timeControl);
  $("#clockOpp .player-name").innerHTML = `${S.opp.name}<small>${S.opp.elo}</small>`;
  $("#clockYou .player-name").innerHTML = `You<small>${loadRating()}</small>`;
  const over = isOver();
  $("#clockYou").classList.toggle("active", !over && S.game.turn() === you);
  $("#clockOpp").classList.toggle("active", !over && S.game.turn() === opp);
  renderClockDigits();

  let lead = 0;
  // Looking back shows what had been taken by then, not by the end.
  const { ply, game: past } = S.review;
  for (const row of (past || S.game).board()) {
    for (const c of row) if (c) lead += (c.color === you ? 1 : -1) * PIECE_VALUE[c.type];
  }
  const hist = S.game.history({ verbose: true }).slice(0, ply === null ? undefined : ply + 1);
  const fill = (el, taker, diff) => {
    const victim = taker === "w" ? "b" : "w";
    const taken = hist.filter((m) => m.color === taker && m.captured).map((m) => m.captured)
      .sort((a, b) => "qrbnp".indexOf(a) - "qrbnp".indexOf(b));
    // The phone has less room: one icon for each kind of piece, and how many.
    const many = (t) => taken.filter((x) => x === t).length;
    el.innerHTML = taken.map((t, i) =>
      `<img class="${!i ? "" : taken[i - 1] !== t ? "next" : "again"}" src="pieces/${victim}${t.toUpperCase()}.svg" alt="${PIECE_WORD[t]}">` +
      (taken[i + 1] !== t && many(t) > 1 ? `<i class="short">${many(t)}</i>` : "")
    ).join("") + (diff > 0 ? `<b>+${diff}</b>` : "");
  };
  if (S.talk) lead = 0; // the score means nothing in a made up position
  fill($("#takenYou"), you, lead);
  fill($("#takenOpp"), opp, -lead);
}

function fmtClock(ms) {
  if (ms < 20000) return (Math.max(0, Math.floor(ms / 100)) / 10).toFixed(1);
  const total = Math.ceil(ms / 1000);
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}

function renderClockDigits() {
  if (!S.timeControl) return;
  const opp = S.playerColor === "w" ? "b" : "w";
  for (const [id, c] of [["#clockYou", S.playerColor], ["#clockOpp", opp]]) {
    $(id + " .clock-time").textContent = fmtClock(S.clock[c]);
    $(id).classList.toggle("low", S.clock[c] < 20000);
  }
}

let lastTick = Date.now();
function tickClock() {
  const now = Date.now();
  // On the phone the clock stops while you are in another app.
  const dt = window.phoneEngine ? Math.min(now - lastTick, 1000) : now - lastTick;
  lastTick = now;
  // The clock starts with the first move, and a practice game waits for you
  // while you are over in the tactics tab.
  if (!S.timeControl || isOver() || !S.game.history().length || S.peek) return;
  if (inTactics() && !S.ranked) return;
  const turn = S.game.turn();
  S.clock[turn] = Math.max(0, S.clock[turn] - dt);
  renderClockDigits();
  if (S.clock[turn] === 0) {
    S.flagged = turn;
    stopThinking();
    S.busy = false;
    checkEnd();
    render();
  }
}

function addIncrement(color) {
  if (S.timeControl) S.clock[color] += S.timeControl.inc;
}

// ---------------------------------------------------------------- moves and looking back

// Numbers moves correctly even when a drill starts in the middle of a game.
function plyInfo(startFen, ply) {
  const p = startFen.split(" ");
  const half = (Number(p[5]) - 1) * 2 + (p[1] === "b" ? 1 : 0) + ply;
  return { no: Math.floor(half / 2) + 1, white: half % 2 === 0 };
}

const track = (kind) => kind === "puzzle"
  ? { game: S.puzzle && S.puzzle.game, startFen: S.puzzle && S.puzzle.data.fen, review: S.puzzleReview, grades: [] }
  : { game: S.game, startFen: S.startFen, review: S.review, grades: blind() ? [] : S.grades };

function fillMoveList(el, kind) {
  const t = track(kind);
  if (!t.game) return;
  const hist = t.game.history();
  const current = t.review.ply ?? hist.length - 1;
  el.innerHTML = hist.length ? "" : '<div class="empty">Moves appear here.<span class="long"> Click one to look back at it.</span></div>';
  let row = null;
  hist.forEach((san, ply) => {
    const { no, white } = plyInfo(t.startFen, ply);
    if (white || !row) {
      row = document.createElement("div");
      row.className = "move-row";
      row.innerHTML = `<span class="move-no">${no}.</span>` + (white ? "" : "<span></span>");
      el.appendChild(row);
    }
    const b = document.createElement("button");
    b.className = "move-cell" + (ply === current ? " current" : "");
    const tag = t.grades[ply] && t.grades[ply].tag;
    b.innerHTML = san + (tag ? `<i class="tag tag-${tag}" title="${MOVE_TAGS[tag].label}">${MOVE_TAGS[tag].symbol}</i>` : "");
    b.onclick = () => setReview(ply, kind);
    // On a touch screen a tap counts as a hover first, and redrawing then loses the tap.
    if (kind === "game" && canHover.matches) {
      const m = t.game.history({ verbose: true })[ply];
      b.onmouseenter = () => { S.hoverMove = { from: m.from, to: m.to }; drawBoard(); };
      b.onmouseleave = () => { S.hoverMove = null; drawBoard(); };
    }
    row.appendChild(b);
  });
  const cur = el.querySelector(".current");
  if (cur) {
    el.scrollTop = cur.offsetTop - el.offsetTop - el.clientHeight / 2;
    el.scrollLeft = cur.offsetLeft - el.offsetLeft - (el.clientWidth - cur.offsetWidth) / 2;
  }
}

// Stepping back never touches the game. It builds a separate board for the
// moment you asked for. ply -1 is the starting position, null is now.
function setReview(ply, kind = "game") {
  const t = track(kind);
  const hist = t.game.history({ verbose: true });
  S.watch++;
  S.what = null;
  // In a reviewed game the last move can be looked at like any other, and
  // going past it returns to the summary.
  const end = kind === "game" && S.summary ? hist.length : hist.length - 1;
  if (ply === null || ply >= end) {
    Object.assign(t.review, { ply: null, game: null, arrow: null });
  } else {
    const replay = new Chess(t.startFen);
    for (let i = 0; i <= ply; i++) replay.move(hist[i].san);
    const m = hist[ply];
    Object.assign(t.review, { ply, game: replay, arrow: m ? { from: m.from, to: m.to } : null });
  }
  if (kind === "puzzle") { drawPuzzleBoard(); return; }
  S.hoverMove = null;
  hush();
  showGrade(t.review.ply);
  render();
  if (S.summary && ply !== null && t.review.ply !== null) sayCard();
}

function stepReview(kind, act) {
  const t = track(kind);
  if (!t.game) return;
  const last = t.game.history().length - 1;
  const at = t.review.ply ?? (kind === "game" && S.summary ? last + 1 : last);
  if (act === "start") setReview(-1, kind);
  else if (act === "end") setReview(null, kind);
  else if (act === "prev") setReview(Math.max(-1, at - 1), kind);
  else setReview(at + 1, kind);
}

function renderReviewBar(kind) {
  const t = track(kind);
  const bar = $(`.review-bar[data-review="${kind}"]`);
  const n = t.game ? t.game.history().length : 0;
  const { ply } = t.review;
  const pos = bar.querySelector(".review-pos");
  pos.classList.toggle("looking", ply !== null);
  if (ply === null) pos.textContent = "Now";
  else if (ply < 0) pos.textContent = "Start";
  else {
    const { no, white } = plyInfo(t.startFen, ply);
    pos.textContent = `Move ${no} ${white ? "white" : "black"}`;
  }
  for (const b of bar.querySelectorAll("button")) {
    const back = b.dataset.act === "start" || b.dataset.act === "prev";
    b.disabled = back ? n === 0 || ply === -1 : ply === null;
  }
}

// ---------------------------------------------------------------- learning from a mistake

const myMistakes = () => S.grades.flatMap((x, i) => (x && x.mine && (x.tag === "blunder" || x.tag === "mistake") ? [i] : []));

function renderMistakeNav() {
  const { ply } = S.review;
  const { talk } = S;
  $("#talkNav").hidden = !talk;
  const list = S.summary && ply !== null ? myMistakes() : [];
  const shown = ply !== null && ply >= 0 && S.summary ? S.grades[ply] : null;
  const canExplore = !!shown && shown.mine && !(S.review.game && S.review.game.isGameOver());
  show($("#exploreBtn"), canExplore);
  $("#exploreBtn").onclick = () => startBranch(ply, true);
  $("#mistakeNav").hidden = !list.length;
  $("#mistakeNavLabel").textContent = talk ? `${talk.at + 1} of ${talk.steps.length}` : "";
  if (talk) renderTalkNav();
  if (!list.length) return;
  const at = list.indexOf(ply);
  $("#mistakeNavLabel").textContent = at < 0 ? `${list.length} mistake${list.length > 1 ? "s" : ""}` : `${at + 1} of ${list.length}`;
  const go = (id, i) => {
    $(id).disabled = i === undefined;
    $(id).onclick = () => setReview(i);
  };
  go("#prevMistake", list.filter((i) => i < ply).pop());
  go("#nextMistake", list.find((i) => i > ply));
}

// One half of the explanation, with its line as moves you can press.
function lineHtml(key, { title, text, steps, score = null }) {
  return `<div class="why ${key}${score !== null && score > -60 ? " good" : ""}"><div class="why-head"><b>${title}</b><button class="watch-btn" data-watch="${key}">Watch</button></div><p>${text}</p><div class="why-line">` +
    steps.map((s, i) => `<button class="step${s.mv.color === myColor() ? " mine" : ""}" data-key="${key}" data-n="${i + 1}">${s.mv.san}</button>`).join("") + "</div></div>";
}

// Shows the board after n moves of a line. Zero is just before the mistake.
function showStep(key, n) {
  const { steps, base } = S.lesson[key];
  const s = steps[n - 1];
  const mine = s && s.mv.color === myColor();
  S.what = {
    key, n, game: new Chess(s ? s.fen : base || S.grades[S.review.ply].fen),
    arrow: s ? { from: s.mv.from, to: s.mv.to, mine } : null,
    caption: s && s.mate ? "Checkmate. The red squares are covered." : s ? `${mine ? "You" : "Them"}: ${explainMove(s.mv).replace(/^./, (c) => c.toLowerCase())}.` : "",
  };
  S.hoverMove = null;
  for (const b of $$("#bestMoves .step")) b.classList.toggle("current", b.dataset.key === key && +b.dataset.n === n);
  drawBoard();
  renderStatus();
  if (s) playMove(S.what.game, s.mv);
}

async function watchLine(key) {
  const id = ++S.watch;
  hush();
  for (let n = 0; n <= S.lesson[key].steps.length; n++) {
    showStep(key, n);
    // With the voice on, each move is explained before the next one is played.
    const told = n && voiceMode() !== "off" ? say(S.what.caption) : null;
    await Promise.all([sleep(n ? 1600 : 800), told]);
    if (S.watch !== id) return;
  }
}

// Puts you back in the moment before your move, against best replies. The
// reviewed game is set aside whole and comes back exactly as it was.
function startBranch(ply, explore = false) {
  const grade = S.grades[ply];
  const saved = Object.fromEntries(Object.keys(freshGame()).map((k) => [k, S[k]]));
  const before = S.game.history({ verbose: true })[explore ? ply : ply - 1];
  const flipped = S.board.flipped;
  const branch = { saved, ply, flipped, grade, explore };
  if (explore) {
    const g = new Chess(grade.fen);
    tryMove(g, grade.uci);
    resetGame({ fen: g.fen(), color: g.turn(), opp: S.opp, branch });
  } else resetGame({ fen: grade.fen, color: S.playerColor, opp: { name: "Stockfish", elo: "" }, branch });
  if (S.board.flipped !== flipped) S.board.setFlipped(flipped);
  S.lastMove = before ? { from: before.from, to: before.to } : null;
  if (explore) askTheirMove();
  else coach("neutral", "Your turn to try", `In the game you played ${grade.san} here. Play something else and see what happens. Stockfish answers with its best moves, so if your idea works here, it really works.`);
  render();
  preAnalyse();
}

function askTheirMove() {
  const { grade } = S.branch;
  coach("neutral", "Now you are " + S.opp.name, `You played ${grade.san}. Move any ${S.playerColor === "w" ? "white" : "black"} piece to see if it works for them. You will be shown your best answer, and why.`);
}

// You move one of their pieces, and the best answer to it is played for you.
async function onExploreMove(from, to, promotion) {
  const gen = S.gen;
  const fen = S.game.fen();
  const mv = S.game.move({ from, to, promotion });
  commit(mv);
  S.busy = true;
  render();
  const pre = await analysed(fen);
  const res = S.game.isGameOver() ? null : await S.engine.analyse(S.game.fen());
  if (S.gen !== gen) return;
  const again = { action: { label: "Try a different move", run: takeBack } };
  if (!res || !res.moves.length) {
    S.busy = false;
    S.ended = true;
    coach("neutral", S.game.isCheckmate() ? "That is checkmate for them" : "That is a draw", `${mv.san} ends the game.`, again);
    render();
    return;
  }
  const { score, pv } = res.moves[0];
  const best = pre[0] || { score: -score, pv: [moveUci(mv)], uci: moveUci(mv) };
  const loss = lossBetween(best.score, -score);
  S.grades[S.game.history().length - 1] = {
    // Losses stop counting once a side is lost, but walking into a quick mate is
    // still the worst thing they could do.
    tag: best.uci !== moveUci(mv) && score > 99600 ? "blunder" : tagMove({ loss, isBest: best.uci === moveUci(mv), score: -score }), mine: false, loss, score: -score, san: mv.san,
    white: score * (mv.color === "w" ? -1 : 1), fen, uci: moveUci(mv), line: pv,
    bestUci: best.uci, bestSan: sanOf(fen, best.uci), bestLine: best.pv, bestScore: best.score,
  };
  setEval(score * (mv.color === "w" ? -1 : 1));
  render();
  await sleep(700);
  if (S.gen !== gen) return;
  const reply = tryMove(S.game, pv[0]);
  commit(reply);
  S.hintArrow = { from: reply.from, to: reply.to, color: "#81b64c" };
  S.busy = false;
  const title = score > 90000 ? "That gets them checkmated" : loss > 180 ? "That is a mistake for them"
    : score > 400 ? "They are still losing" : loss <= 40 ? "That is their best try" : "They can play that";
  if (S.game.isGameOver()) {
    S.ended = true;
    playGameEnd();
  }
  const story = replyStory(fen, moveUci(mv), pv, score);
  coach(score > -60 ? "good" : "neutral", title, `${mv.captured ? "" : `They play ${mv.san}. `}${story.text}`, again);
  render();
}

// Works out what happens if they take, once, and keeps it with the game.
async function findTries(ply) {
  const grade = S.grades[ply];
  const { gen } = S;
  const g = new Chess(grade.fen);
  tryMove(g, grade.uci);
  const fen = g.fen();
  const tries = [];
  await null; // the caller is still painting
  for (const uci of temptingReplies(grade)) {
    const after = new Chess(fen);
    tryMove(after, uci);
    if (after.isGameOver()) continue;
    const res = await S.engine.analyse(after.fen());
    // You have moved on, so leave the engine to whatever you want next.
    if (S.gen !== gen || S.review.ply !== ply) return;
    if (res.moves.length) tries.push({ uci, score: res.moves[0].score, pv: res.moves[0].pv.slice(0, 12) });
  }
  grade.tries = tries;
  const rec = games.find((x) => x.id === S.id);
  if (rec && rec.review && rec.review.grades[ply]) {
    rec.review.grades[ply].tries = tries;
    saveGames();
  }
  if (!S.what) {
    const quiet = !isSpeaking();
    showGrade(ply);
    drawBoard();
    if (quiet) sayCard();
  }
}

function endBranch() {
  const { saved, ply, flipped } = S.branch;
  stopThinking();
  closePromotion();
  hideGuide();
  Object.assign(S, saved);
  clearSelection(S.board);
  S.board.setFlipped(flipped);
  resetPreview();
  renderGames();
  setReview(ply);
}

// While looking back, the coach talks about the move you are looking at.
function showGrade(ply) {
  if (blind()) return;
  const grade = ply === null ? null : S.grades[ply];
  if (!grade) {
    if (S.coachNow) paintCoach(S.coachNow);
    return;
  }
  const { tag, san, mine } = grade;
  const bad = BAD.includes(tag);
  const who = mine ? "You" : S.opp.name;
  let text, html = "";
  if (bad) {
    S.lesson = lesson(grade);
    text = mine ? "" : `${who} played ${san}.`;
    html = lineHtml("bad", S.lesson.bad) + lineHtml("good", S.lesson.good) +
      (S.lesson.tip ? `<div class="tip"><b>Remember</b>${S.lesson.tip}</div>` : "");
  } else {
    text = `${who} played ${san}. ${mine && S.summary ? goodMoveWords(grade) : ideaOf(grade)}`;
    if (mine && S.summary) {
      if (!grade.tries) {
        html = '<div class="label">Checking what they could do</div>';
        findTries(ply);
      } else {
        const g = new Chess(grade.fen);
        tryMove(g, grade.uci);
        S.lesson = Object.fromEntries(grade.tries.map((t, i) => ["try" + i, replyStory(g.fen(), t.uci, t.pv, t.score)]));
        html = Object.entries(S.lesson).map(([k, v]) => lineHtml(k, v)).join("");
      }
    }
  }
  paintCoach({
    kind: bad ? tag : "good", title: MOVE_TAGS[tag].label + (bad && mine ? `: ${san}` : ""), text, html,
    action: S.summary && mine ? { label: "Play from here", run: () => startBranch(ply) } : null,
  });
  if (grade.white !== undefined) setEval(grade.white);
}

// ---------------------------------------------------------------- coach

function coach(kind, title, text, { action = null, best = null, html = "", quiet = false } = {}) {
  S.coachNow = { kind, title, text, action, best, html };
  paintCoach(S.coachNow);
  // A lesson does its own talking, and waits for it.
  if (!quiet && !S.talk) sayCard();
}

// Reads the coach's card out loud. "Mistakes" keeps quiet about everything else.
function sayCard(always = false) {
  if (blind()) return;
  const mode = voiceMode();
  const card = $("#coachBox");
  if (!always && (mode === "off" || (mode === "mistakes" && !BAD.some((k) => card.classList.contains(k))))) return;
  const parts = [$("#coachTitle").textContent, $("#coachText").textContent];
  for (const el of $$("#bestMoves .why, #bestMoves .tip")) parts.push(el.querySelector("b").textContent, el.querySelector("p")?.textContent ?? el.lastChild.textContent);
  say(parts.filter(Boolean).map((t) => (/[.!?]$/.test(t.trim()) ? t : t + ".")).join(" "));
}

function paintCoach({ kind, title, text, action, best, html = "" }) {
  $("#coachBox").className = "card coach " + kind;
  $("#coachTitle").textContent = title;
  $("#coachText").textContent = text;
  const btn = $("#retryBtn");
  show(btn, !!action);
  if (action) {
    btn.textContent = action.label;
    btn.onclick = action.run;
  }
  let extra = html;
  if (best && best.length) {
    extra += '<div class="label">Best moves</div>' +
      best.slice(0, 3).map((m) => `<div class="bm-item"><b>${m.san}</b><span>${fmtScore(m.score)}</span></div>`).join("");
  }
  $("#bestMoves").innerHTML = extra;
  $(".coach-body").scrollTop = 0;
  // On the phone the page scrolls: new words start at their top, under the board.
  const page = $("main");
  page.scrollTop = Math.min(page.scrollTop, $("#clockRow").offsetHeight);
}

function renderCoachButtons() {
  const on = !isOver() && !exploring() && !inLesson() && S.review.ply === null;
  show($("#showMeBtn"), on);
  show($("#threatBtn"), on && !S.peek);
  show($("#deeperBtn"), on && !S.peek);
  $("#showMeBtn").textContent = S.peek ? "Put it back" : "Show me what happens";
  $("#undoBtn").disabled = S.past || S.ranked || inLesson() || !!S.flagged || S.resigned;
  $("#hintBtn").disabled = !on || !!S.peek;
  $("#resignBtn").disabled = isOver() || inLesson() || !S.game.history().length;
  $("#previewBox").hidden = !settings.preview;
  $("#newGame").textContent = S.branch ? "Back to review" : "New game";
  if (S.branch) $("#resignBtn").disabled = true;
  renderMistakeNav();
}

// The engine's view of a position, remembered so nothing is worked out twice.
function analysed(fen) {
  if (S.pre && S.pre.fen === fen) return S.pre.promise;
  const pre = { fen, moves: null };
  pre.promise = S.engine.analyse(fen, { multipv: 5 }).then((r) => (pre.moves = r.moves));
  S.pre = pre;
  return pre.promise;
}

async function preAnalyse() {
  if (isOver() || blind()) return;
  const fen = S.game.fen();
  const moves = await analysed(fen);
  if (S.game.fen() === fen && moves.length && S.review.ply === null) {
    setEval(moves[0].score * (S.game.turn() === "w" ? 1 : -1));
  }
}

async function hint() {
  if (blind() || isOver() || !myTurn() || S.peek) return;
  const fen = S.game.fen();
  const [best] = await analysed(fen);
  if (!best || S.game.fen() !== fen) return;
  S.hintArrow = { from: best.uci.slice(0, 2), to: best.uci.slice(2, 4) };
  coach("neutral", "Hint", `Follow the blue arrow: ${sanOf(fen, best.uci)}, because ${purposeOf(fen, best.uci)}.`);
  render();
}

async function lookDeeper() {
  if (isOver() || blind() || S.peek) return;
  const fen = S.game.fen();
  const btn = $("#deeperBtn");
  btn.disabled = true;
  btn.textContent = "Thinking...";
  const res = await S.engine.analyse(fen, { level: "deep", multipv: 3 });
  btn.disabled = false;
  btn.textContent = "Think deeper";
  if (S.game.fen() !== fen || !res.moves.length) return;
  const list = res.moves.map((m) => ({ san: sanOf(fen, m.uci), score: m.score }));
  coach("neutral", "A deeper look", `The best move is ${list[0].san}, because ${purposeOf(fen, res.moves[0].uci)}.`, { best: list });
}

// What would they play if it were their turn? That is what a threat is.
async function explainThreats() {
  if (isOver() || blind() || !myTurn() || S.peek) return;
  const g = S.game;
  const fen = g.fen();
  if (g.isCheck()) {
    coach("inaccuracy", "You are in check", "Your king is attacked. Move it, block the attack, or take the piece that is checking you.");
    return;
  }
  const flipped = withTurn(g, S.playerColor === "w" ? "b" : "w").fen();
  const res = await S.engine.analyse(flipped);
  if (S.game.fen() !== fen) return;
  const danger = inDanger(g, S.playerColor);
  const best = res.moves[0];
  let text = danger.length
    ? "They can win your " + danger.map((d) => `${PIECE_WORD[d.type]} on ${d.square}`).join(" and your ") + "."
    : "None of your pieces are in danger right now.";
  if (best) {
    const theirs = swapSides(purposeOf(flipped, best.uci));
    text += ` If it were their turn they would play ${sanOf(flipped, best.uci)}, because ${theirs}.`;
    S.hintArrow = { from: best.uci.slice(0, 2), to: best.uci.slice(2, 4) };
  }
  coach(danger.length ? "mistake" : "neutral", "What they want", text);
  render();
}

// Puts the engine's move on the board so the result is seen, then takes it off.
async function showMe() {
  if (S.peek) {
    S.game.undo();
    S.lastMove = S.peek.lastMove;
    S.peek = null;
    render();
    return;
  }
  if (isOver() || blind() || !myTurn() || S.busy) return;
  const fen = S.game.fen();
  const [best] = await analysed(fen);
  if (!best || S.game.fen() !== fen || S.busy) return;
  const mv = tryMove(S.game, best.uci);
  if (!mv) return;
  S.peek = { lastMove: S.lastMove };
  S.lastMove = { from: mv.from, to: mv.to };
  playMove(S.game, mv);
  coach("neutral", mv.san, `This is the best move, because ${purposeOf(fen, best.uci)}. Put it back, then play it yourself.`);
  render();
}

// ---------------------------------------------------------------- playing

function onSelect(sq) {
  if (S.talk && !S.talk.asking) return;
  if (S.review.ply !== null || S.busy || S.peek || isOver() || !myTurn()) return;
  const piece = S.game.get(sq);
  if (piece && piece.color === S.playerColor) {
    S.board.selected = sq;
    S.board.legal = S.game.moves({ square: sq, verbose: true }).map((m) => m.to);
  }
  drawBoard();
}

function clearSelection(view) {
  view.selected = null;
  view.legal = [];
}

// Shared by the game and the puzzles: checks the move, asks what to promote to
// when that matters, then hands it on.
function chooseMove(game, view, boardSel, from, to, redraw, play) {
  const options = game.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  clearSelection(view);
  if (!options.length) {
    playIllegal();
    redraw();
    return;
  }
  redraw();
  if (options[0].promotion) askPromotion({ to, colour: game.turn(), board: boardSel, onPick: (p) => play(from, to, p) });
  else play(from, to);
}

function onMove(from, to) {
  if (S.review.ply !== null) { setReview(null); return; }
  if (S.busy || S.peek || isOver() || !myTurn() || (S.talk && !S.talk.asking)) return;
  chooseMove(S.game, S.board, "#board", from, to, drawBoard,
    exploring() ? onExploreMove : S.drill ? onDrillMove : S.test ? onTestMove : S.talk ? onTalkMove : applyPlayerMove);
}

const PROMOTION_CHOICES = [["q", "queen"], ["n", "knight"], ["r", "rook"], ["b", "bishop"]];

function closePromotion() {
  const old = $(".promo-picker");
  if (old) old.remove();
  document.removeEventListener("pointerdown", onPromotionOutside, true);
  document.removeEventListener("keydown", onPromotionKey, true);
}
function onPromotionOutside(e) { if (!e.target.closest(".promo-picker")) closePromotion(); }
function onPromotionKey(e) { if (e.key === "Escape") closePromotion(); }

function askPromotion({ to, colour, onPick, board }) {
  closePromotion();
  const cell = $(`${board} .sq[data-square="${to}"]`);
  const wrap = cell.closest(".board-wrap");
  const size = cell.offsetHeight;
  const c = cell.getBoundingClientRect(), w = wrap.getBoundingClientRect();
  const top = c.top - w.top;
  const box = document.createElement("div");
  box.className = "promo-picker";
  box.style.left = c.left - w.left + "px";
  box.style.top = (top > w.height / 2 ? top - size * 3 : top) + "px";
  for (const [code, word] of PROMOTION_CHOICES) {
    const b = document.createElement("button");
    b.className = "promo-btn";
    b.style.width = b.style.height = size + "px";
    b.title = "Promote to a " + word;
    b.innerHTML = `<img src="pieces/${colour}${code.toUpperCase()}.svg" alt="${word}">`;
    b.onclick = () => { closePromotion(); onPick(code); };
    box.appendChild(b);
  }
  wrap.appendChild(box);
  setTimeout(() => {
    document.addEventListener("pointerdown", onPromotionOutside, true);
    document.addEventListener("keydown", onPromotionKey, true);
  });
}

function startPractice({ color, elo = settings.elo } = {}) {
  if (!canLeave()) return;
  const side = color || (settings.side === "r" ? (Math.random() < 0.5 ? "w" : "b") : settings.side);
  resetGame({ color: side, clock: true, opp: { name: nearestBot(elo).name, elo } });
  coach("neutral", "New game", "Before every move ask: what are they threatening, and is my move safe?", { quiet: true });
  playStart();
  render();
  if (myTurn()) preAnalyse();
  else botTurn();
}

function startRanked() {
  if (!canLeave()) return;
  const rating = loadRating();
  const bot = nearestBot(rating);
  resetGame({
    color: Math.random() < 0.5 ? "w" : "b", clock: true, ranked: true, startRating: rating,
    opp: { name: bot.name, elo: bot.elo },
  });
  playStart();
  render();
  if (!myTurn()) botTurn();
}

const startFromPanel = () => (settings.ranked ? startRanked() : startPractice());

// Puts a move on the live board and does the bookkeeping every move needs.
// A game being played is kept after every move, so closing the app (or the
// phone closing it for you) never loses it.
function keepCurrent() {
  if (S.peek) return;
  const moves = S.game.history();
  const live = moves.length && !isOver() && S.startFen === START_FEN &&
    !inLesson() && !S.branch && !S.guided && !S.endgame && !S.past;
  try {
    if (!live) localStorage.removeItem(KEY.current);
    else {
      const { id, opp, ranked, startRating, timeControl, clock, grades, playerColor: color } = S;
      localStorage.setItem(KEY.current, JSON.stringify({ id, opp, ranked, startRating, timeControl, clock, grades, color, moves }));
    }
  } catch { /* full: the game itself still carries on */ }
}

function resumeGame({ moves, grades, color, clock, ...rest }) {
  resetGame({ color, ...rest });
  S.clock = clock;
  for (const san of moves) {
    const mv = S.game.move(san);
    S.lastMove = { from: mv.from, to: mv.to };
  }
  grades.forEach((g, i) => { if (g) S.grades[i] = g; });
  keepCurrent();
  coach("neutral", "Welcome back", `Your game against ${S.opp.name} carries on where you left it.`);
  render();
  if (myTurn()) preAnalyse();
  else botTurn();
}

function commit(mv) {
  S.lastMove = { from: mv.from, to: mv.to };
  S.hintArrow = null;
  hideGuide();
  addIncrement(mv.color);
  playMove(S.game, mv);
  resetPreview();
  keepCurrent();
}

async function applyPlayerMove(from, to, promotion) {
  hush();
  const gen = S.gen;
  const fenBefore = S.game.fen();
  const mv = S.game.move({ from, to, promotion });
  commit(mv);
  S.busy = true;
  render();

  if (!S.ranked) {
    const grade = await gradeMove(fenBefore, mv, S.game.fen());
    if (S.gen !== gen) return;
    if (grade) {
      S.grades[S.game.history().length - 1] = grade;
      setEval(grade.white);
      sayGrade(grade, fenBefore);
    }
    followGuide(mv, fenBefore);
  }
  S.busy = false;
  if (checkEnd()) { render(); return; }
  render();
  if (S.guided) stepGuided();
  else botTurn();
}

// Grades one move of yours while you play.
async function gradeMove(fenBefore, mv, fenAfter) {
  const pre = await analysed(fenBefore);
  if (!pre.length) return null;
  const best = pre[0];
  const uci = moveUci(mv);
  const after = new Chess(fenAfter);
  let score, reply = [];
  if (after.isCheckmate()) score = 99900;
  else if (after.isGameOver()) score = 0;
  else {
    const listed = pre.find((m) => m.uci === uci);
    if (listed) { score = listed.score; reply = listed.pv.slice(1); }
    else {
      const res = await S.engine.analyse(fenAfter);
      if (!res.moves.length) return null;
      score = -res.moves[0].score;
      reply = res.moves[0].pv;
    }
  }
  const loss = lossBetween(best.score, score);
  const book = S.startFen === START_FEN && isBookMove(S.game.history());
  return {
    tag: tagMove({
      loss, isBest: uci === best.uci || after.isCheckmate(),
      gap: pre.length > 1 ? lossBetween(best.score, pre[1].score) : 0,
      book, sacrifice: isSacrifice(after, mv), score,
    }),
    san: mv.san, mine: true, loss, score,
    bestSan: sanOf(fenBefore, best.uci), bestUci: best.uci, why: purposeOf(fenBefore, best.uci),
    white: score * (mv.color === "w" ? 1 : -1),
    fen: fenBefore, uci, line: reply, bestLine: best.pv, bestScore: best.score,
    list: pre.slice(0, 3).map((m) => ({ san: sanOf(fenBefore, m.uci), score: m.score })),
  };
}

function sayGrade(g, fenBefore) {
  const extra = { best: g.list, quiet: !!S.guided && !BAD.includes(g.tag) };
  const idea = BAD.includes(g.tag) ? "" : ideaOf(g);
  // Trying again after a mistake: say plainly whether this one is better.
  if (S.branch && S.game.history().length === 1 && g.loss <= 90) {
    coach("good", "That is better", `${g.san} works, because ${purposeOf(fenBefore, g.uci, 3)}. Keep playing to see how it goes, or go back to the review.`, extra);
    return;
  }
  const better = `${g.bestSan} was better, because ${g.why}.`;
  if (g.tag === "blunder" || g.tag === "mistake") {
    const cost = g.score < -90000 ? `${g.san} lets them force checkmate.` : `${g.san} costs you about ${Math.max(1, Math.round(g.loss / 100))} points.`;
    extra.action = { label: "Take it back and try again", run: takeBack };
    coach(g.tag, MOVE_TAGS[g.tag].label, `${cost} ${better}`, extra);
    if (!S.branch) recordMistake(fenBefore, g);
  } else if (g.tag === "inaccuracy") coach("inaccuracy", "Inaccuracy", `Nothing is broken, but ${better}`, extra);
  else if (g.tag === "book") coach("good", "Book move", `${g.san} is a known good opening move. ${idea}`, extra);
  else if (g.tag === "brilliant") coach("good", "Brilliant", `You gave up material with ${g.san} and it works.`, extra);
  else if (g.tag === "great") coach("good", "Great move", `${g.san} was the only move that kept your position this good. ${idea}`, extra);
  else if (g.tag === "best") coach("good", "Best move", `${g.san} is exactly what the engine would play. ${idea}`, extra);
  else if (g.tag === "excellent") coach("good", "Excellent", `${g.san} is as good as the engine's own choice. ${idea}`, extra);
  else coach("good", "Good", `${g.san} is a sound move. ${idea}`, extra);
}

// Short on time, a bot thinks less, like a person would.
function botDepth(cfg) {
  if (!S.timeControl) return cfg.depth;
  const left = S.clock[S.game.turn()];
  return Math.min(cfg.depth, left < 15000 ? 6 : left < 45000 ? 9 : left < 120000 ? 11 : 14);
}

async function botTurn() {
  if (isOver()) return;
  const gen = S.gen;
  const g = S.game;
  S.busy = true;
  renderStatus();
  const cfg = botConfig(S.opp.elo);
  let moves = [];
  try {
    // The pause lets you see your own move land before the reply.
    const [res] = await Promise.all([
      S.branch ? S.engine.analyse(g.fen())
        : S.bots.analyse(g.fen(), { depth: botDepth(cfg), multipv: Math.max(2, cfg.pool) }),
      sleep(450),
    ]);
    moves = res.moves;
  } catch (e) {
    console.error("bot analysis failed", e);
  }
  if (S.gen !== gen) return;
  const pick = pickMove(moves, S.branch ? { pool: 1, temp: 1, random: 0 } : cfg, g);
  commit(g.move({ from: pick.from, to: pick.to, promotion: pick.promotion }));
  S.busy = false;
  if (checkEnd()) { render(); return; }
  render();
  if (S.guided) stepGuided();
  else preAnalyse();
}

function takeBack() {
  if (S.past || S.ranked || inLesson() || S.flagged || S.resigned) return;
  if (S.peek) { showMe(); return; }
  if (!S.game.history({ verbose: true }).some((m) => m.color === S.playerColor)) return;
  stopThinking();
  closePromotion();
  do S.game.undo(); while (!myTurn());
  const hist = S.game.history({ verbose: true });
  const last = hist[hist.length - 1];
  S.busy = false;
  S.ended = false;
  S.cardClosed = false;
  S.summary = null;
  S.lastMove = last ? { from: last.from, to: last.to } : null;
  S.grades.length = hist.length;
  keepCurrent();
  S.hintArrow = null;
  S.review = { ply: null, game: null, arrow: null };
  clearSelection(S.board);
  hideGuide();
  if (exploring()) askTheirMove();
  else coach("neutral", "Try again", "Look at every check, capture and threat before you move.");
  render();
  if (S.guided) {
    syncGuide();
    stepGuided();
  } else preAnalyse();
}

// ---------------------------------------------------------------- the end of a game

function gameOverInfo() {
  const g = S.game;
  if (S.resigned) return { title: "You resigned", sub: S.opp.name + " wins", why: "Before resigning, check you are really lost. Beginners often resign games they could still save.", result: "lose" };
  if (S.flagged) {
    const lost = S.flagged === S.playerColor;
    return { title: "Out of time", sub: lost ? S.opp.name + " wins" : "You win", why: lost ? "Your clock ran out." : "Their clock ran out.", result: lost ? "lose" : "win" };
  }
  if (g.isCheckmate()) {
    const won = !myTurn();
    return { title: "Checkmate", sub: won ? "You win" : S.opp.name + " wins", why: won ? "Their king is attacked and has nowhere to go." : "Your king is attacked and has nowhere to go.", result: won ? "win" : "lose" };
  }
  if (g.isStalemate()) return { title: "Stalemate", sub: "It is a draw", why: "The side to move has no legal move but is not in check.", result: "draw" };
  if (g.isThreefoldRepetition()) return { title: "Draw", sub: "By repetition", why: "The same position came up three times.", result: "draw" };
  if (g.isInsufficientMaterial()) return { title: "Draw", sub: "Not enough pieces", why: "Neither side has enough left to checkmate.", result: "draw" };
  return { title: "Draw", sub: "Fifty move rule", why: "Fifty moves passed with no capture and no pawn move.", result: "draw" };
}

// Runs once, however the game ended.
function checkEnd() {
  if (!isOver()) return false;
  if (S.ended) return true;
  S.ended = true;
  keepCurrent();
  S.flash = null;
  closePromotion();
  clearSelection(S.board);
  playGameEnd();
  const info = gameOverInfo();
  if (S.ranked) settleRanked(info.result);
  if (S.endgame) { finishEndgame(info); return true; }
  if (S.branch) {
    coach(info.result === "win" ? "good" : "neutral", info.title, `${info.sub}. ${info.why}`, { action: { label: "Back to my review", run: endBranch } });
    return true;
  }
  keepGame(info);
  coach(info.result === "win" ? "good" : "neutral", info.title, info.sub + ". Review the game to see every move graded and what to work on.",
    { action: { label: "Review this game", run: reviewGame } });
  return true;
}

// ---------------------------------------------------------------- finished games

function keepGame(info) {
  const moves = S.game.history();
  if (moves.length < 2 || S.startFen !== START_FEN) return;
  // Undoing a finished game and ending it again replaces it, not doubles it.
  games = games.filter((g) => g.id !== S.id);
  games.push({
    id: S.id, date: Date.now(), moves, color: S.playerColor, opp: S.opp, result: info.result,
    ranked: S.ranked, change: S.ranked ? S.ratingChange : 0, resigned: S.resigned, flagged: S.flagged,
  });
  saveGames();
  renderGames();
}

// The review is kept with the game, so opening it again is instant. The
// positions are left out because replaying the moves gives them back.
function keepReview(acc) {
  const rec = games.find((g) => g.id === S.id);
  if (!rec) return;
  rec.review = {
    acc,
    grades: S.grades.map(({ fen, mine, san, uci, white, ...g }) => ({ ...g, line: g.line.slice(0, 12), bestLine: g.bestLine.slice(0, 12) })),
  };
  saveGames();
  renderGames();
}

function dayWords(ms) {
  const d = new Date(ms);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return days === 0 ? time : days === 1 ? "yesterday" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function renderGames() {
  $("#gameCount").textContent = games.length;
  const el = $("#gameList");
  el.innerHTML = games.length ? "" : '<div class="empty">Nothing here yet. Every game you finish from now on is kept here.</div>';
  for (const rec of games.slice().reverse()) {
    const b = document.createElement("button");
    b.className = "row-btn" + (S.past && S.id === rec.id ? " active" : "");
    const word = { win: "Won", lose: "Lost", draw: "Draw" }[rec.result];
    const change = rec.ranked ? `, ranked ${rec.change > 0 ? "+" : ""}${rec.change}` : "";
    b.innerHTML = `<span><b class="${rec.result}">${word}</b> ${rec.result === "lose" ? "to" : "against"} ${rec.opp.name}, ${rec.opp.elo}${change}</span>` +
      `<small>${rec.review ? rec.review.acc.you + "%, " : ""}${dayWords(rec.date)}</small>`;
    b.title = new Date(rec.date).toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short" });
    b.onclick = () => openGame(rec);
    el.appendChild(b);
  }
}

// One stray click should not throw away a game you are playing.
let leaving = null;
function openGame(rec) {
  if (!canLeave()) return;
  if (!isOver() && !inLesson() && !S.branch && S.game.history().length > 1 && leaving !== rec.id) {
    leaving = rec.id;
    flash("Pick it again to leave this game.");
    setTimeout(() => { leaving = null; }, 3500);
    return;
  }
  leaving = null;
  resetGame({
    color: rec.color, opp: rec.opp, id: rec.id, past: true, ranked: rec.ranked, rated: true, ended: true, cardClosed: true,
    resigned: rec.resigned, flagged: rec.flagged,
  });
  const grades = rec.review ? rec.review.grades : [];
  rec.moves.forEach((san, i) => {
    const fen = S.game.fen();
    const mv = S.game.move(san);
    S.lastMove = { from: mv.from, to: mv.to };
    const g = grades[i];
    if (g) S.grades[i] = { ...g, fen, san, uci: moveUci(mv), mine: mv.color === rec.color, white: g.score * (mv.color === "w" ? 1 : -1) };
  });
  if (rec.review) showSummary(rec.review.acc);
  else {
    const info = gameOverInfo();
    coach("neutral", info.title, info.sub + ". This game has not been reviewed yet.", { action: { label: "Review this game", run: reviewGame } });
  }
  resetPreview();
  render();
}

function settleRanked(result) {
  if (S.rated) return;
  S.rated = true;
  const before = S.startRating;
  let after = before;
  if (result !== "draw") {
    const expected = 1 / (1 + Math.pow(10, (S.opp.elo - before) / 400));
    after = Math.max(100, Math.round(before + 32 * ((result === "win" ? 1 : 0) - expected)));
  }
  store.set(KEY.rating, after);
  S.ratingChange = after - before;
  renderPanel();
}

function renderGameOver() {
  const box = $("#gameOver");
  if (!isOver() || S.cardClosed || S.branch || inLesson() || S.review.ply !== null) {
    box.classList.remove("show");
    return;
  }
  const info = gameOverInfo();
  $("#gameOverTitle").textContent = info.title;
  $("#gameOverSub").textContent = info.sub;
  $("#gameOverWhy").textContent = info.why;
  const el = $("#gameOverRating");
  const d = S.ratingChange;
  el.textContent = !S.ranked ? "" : d ? `Rating ${loadRating()} (${d > 0 ? "up" : "down"} ${Math.abs(d)})` : `Rating stays at ${loadRating()}`;
  el.className = "ranked-result " + (d > 0 ? "up" : d < 0 ? "down" : "");
  box.className = "gameover show " + info.result;
}

// First press asks, second press does it.
let resignTimer = null;
function disarmResign() {
  clearTimeout(resignTimer);
  resignTimer = null;
  $("#resignBtn").textContent = "Resign";
}
function resign() {
  if (isOver() || inLesson()) return;
  if (!resignTimer) {
    $("#resignBtn").textContent = isPhone.matches ? "Sure?" : "Press again to resign";
    resignTimer = setTimeout(disarmResign, 3000);
    return;
  }
  disarmResign();
  stopThinking();
  S.busy = false;
  if (S.peek) showMe();
  S.resigned = true;
  hideGuide();
  checkEnd();
  render();
}

// Goes through the whole game with the engine and grades both sides.
async function reviewGame() {
  if (S.busy || !isOver() || S.summary) { S.cardClosed = true; render(); return; }
  const gen = S.gen;
  const hist = S.game.history({ verbose: true });
  S.cardClosed = true;
  S.busy = true;
  render();

  // Score every position once, from the point of view of the side to move.
  const g = new Chess(S.startFen);
  const views = [];
  for (let i = 0; i <= hist.length; i++) {
    coach("neutral", "Reviewing your game", `Checking move ${Math.min(i + 1, hist.length)} of ${hist.length}.`);
    if (g.isCheckmate()) views.push({ fen: g.fen(), score: -100000, gap: 0 });
    else if (i === hist.length && g.isGameOver()) views.push({ fen: g.fen(), score: 0, gap: 0 });
    else {
      const { moves } = await S.engine.analyse(g.fen(), { level: "review", multipv: 2 });
      if (S.gen !== gen) return;
      views.push({
        fen: g.fen(), score: moves[0].score, best: moves[0].uci, pv: moves[0].pv,
        gap: moves[1] ? lossBetween(moves[0].score, moves[1].score) : 0,
      });
    }
    if (i < hist.length) g.move(hist[i].san);
  }

  const acc = { w: [], b: [] };
  const replay = new Chess(S.startFen);
  const sans = [];
  hist.forEach((m, i) => {
    const v = views[i];
    const score = -views[i + 1].score;
    const isBest = moveUci(m) === v.best;
    const loss = isBest ? 0 : lossBetween(v.score, score);
    replay.move(m.san);
    sans.push(m.san);
    const mine = m.color === S.playerColor;
    const grade = {
      tag: tagMove({
        loss, isBest: isBest || replay.isCheckmate(), gap: v.gap, score,
        book: S.startFen === START_FEN && isBookMove(sans), sacrifice: isSacrifice(replay, m),
      }),
      san: m.san, mine, loss, score, bestUci: v.best, bestSan: sanOf(v.fen, v.best), why: purposeOf(v.fen, v.best),
      white: score * (m.color === "w" ? 1 : -1),
      fen: v.fen, uci: moveUci(m), line: views[i + 1].pv || [], bestLine: v.pv, bestScore: v.score,
    };
    S.grades[i] = grade;
    acc[m.color].push(isBest ? 100 : moveAccuracy(v.score, score));
    if (mine && (grade.tag === "blunder" || grade.tag === "mistake")) recordMistake(v.fen, grade, true);
  });
  S.busy = false;

  const avg = (l) => (l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : 100);
  const summary = { you: avg(acc[S.playerColor]), opp: avg(acc[S.playerColor === "w" ? "b" : "w"]) };
  if (!S.endgame) {
    const mine = S.grades.filter((x) => x.mine);
    const count = (t) => mine.filter((x) => x.tag === t).length;
    // A game reviewed late still counts for the day it was played.
    const rec = games.find((g) => g.id === S.id);
    progress.games.push({ d: rec ? rec.date : Date.now(), b: count("blunder"), m: count("mistake"), n: mine.length });
    progress.games = progress.games.sort((a, b) => a.d - b.d).slice(-30);
    saveProgress();
  }
  keepReview(summary);
  renderToday();
  showSummary(summary);
  render();
}

function showSummary(acc) {
  S.summary = true;
  const last = S.grades[S.grades.length - 1];
  if (last) setEval(last.white);
  const mine = S.grades.filter((x) => x.mine);
  const count = (t) => mine.filter((x) => x.tag === t).length;
  const first = myMistakes()[0];
  coach("neutral", "Game review", first === undefined ? "No mistakes. Well played." : "", {
    html: `<div class="acc"><div>You<b>${acc.you}%</b></div><div>${S.opp.name}<b>${acc.opp}%</b></div></div>` +
      Object.keys(MOVE_TAGS).filter(count).map((t) =>
        `<div class="count-row"><i class="tag tag-${t}">${MOVE_TAGS[t].symbol}</i>${MOVE_TAGS[t].label}<b>${count(t)}</b></div>`).join(""),
    action: first === undefined ? null : { label: "Go to my first mistake", run: () => setReview(first) },
  });
}

// ---------------------------------------------------------------- mistakes

function recordMistake(fen, g, reviewing = false) {
  const seen = mistakes.find((m) => m.fen === fen);
  // Already counted while you were playing this same game.
  if (seen && reviewing && seen.game === S.id) return;
  if (seen) {
    if (seen.last !== S.gen) seen.times = (seen.times || 1) + 1;
    Object.assign(seen, { played: g.san, best: g.bestSan, loss: Math.round(g.loss), date: Date.now(), wins: 0, last: S.gen, game: S.id });
  } else {
    mistakes.push({ fen, played: g.san, best: g.bestSan, loss: Math.round(g.loss), date: Date.now(), times: 1, wins: 0, last: S.gen, game: S.id });
  }
  saveMistakes();
  renderMistakes();
  renderToday();
}

// Ones you have not fixed yet come first, newest first.
const drillOrder = () => mistakes.slice().sort((a, b) => (a.wins || 0) - (b.wins || 0) || b.date - a.date);

function renderMistakes() {
  $("#mistakeCount").textContent = mistakes.length;
  $("#drillStart").disabled = $("#clearMistakes").disabled = !mistakes.length;
  const el = $("#mistakeList");
  el.innerHTML = mistakes.length ? "" : '<div class="empty">Nothing here yet. Play a game and your mistakes will be saved for you.</div>';
  for (const m of drillOrder().slice(0, 60)) {
    const b = document.createElement("button");
    b.className = "row-btn" + (m.wins ? " done" : "");
    const cost = Math.max(1, Math.round(Math.min(m.loss, 2000) / 100));
    b.innerHTML = `<span>${m.played ? `You played <b>${m.played}</b>` : "A saved position"}${m.times > 1 ? `, ${m.times} times` : ""}</span>` +
      `<small>${m.wins ? `Fixed ${m.wins} time${m.wins > 1 ? "s" : ""}` : `cost ${cost} point${cost > 1 ? "s" : ""}`}</small>`;
    b.onclick = () => startDrill([m]);
    el.appendChild(b);
  }
}

function todaysBlunders() {
  const midnight = new Date().setHours(0, 0, 0, 0);
  return mistakes.filter((m) => m.date >= midnight && !m.wins);
}

function startDrill(list) {
  if (!list.length || !canLeave()) return;
  S.drillQueue = list.slice();
  if (inTactics()) switchTab("mistakes");
  nextDrill();
}

function nextDrill() {
  const m = S.drillQueue.shift();
  if (!m) { startPractice(); return; }
  resetGame({ fen: m.fen, color: m.fen.split(" ")[1], drill: { m, tries: 0 }, opp: { name: "Your mistake", elo: "" } });
  coach("neutral", "Find the better move", (m.played ? `Last time you played ${m.played} here. ` : "You went wrong here before. ") + "What should you play instead?");
  render();
  preAnalyse();
}

async function onDrillMove(from, to, promotion) {
  const gen = S.gen;
  const { m } = S.drill;
  const fenBefore = S.game.fen();
  const mv = S.game.move({ from, to, promotion });
  commit(mv);
  S.busy = true;
  render();
  const grade = await gradeMove(fenBefore, mv, S.game.fen());
  if (S.gen !== gen) return;
  if (!grade || grade.loss <= 90 || S.game.isCheckmate()) {
    m.wins = (m.wins || 0) + (S.drill.tries ? 0 : 1);
    saveMistakes();
    renderMistakes();
    const left = S.drillQueue.length;
    // Busy stays on: this position is finished.
    coach("good", "That is it", `${mv.san} is right, because ${purposeOf(fenBefore, moveUci(mv))}.`,
      { action: { label: left ? `Next one, ${left} left` : "Done, back to a game", run: nextDrill } });
    return;
  }
  S.drill.tries++;
  playIllegal();
  coach("blunder", "Not that one", `${mv.san} still loses something. ` +
    (S.drill.tries > 1 ? `The blue arrow shows ${grade.bestSan}, because ${grade.why}.` : "Look at what they can take."));
  await sleep(1200);
  if (S.gen !== gen) return;
  S.game.undo();
  S.busy = false;
  S.lastMove = null;
  if (S.drill.tries > 1) S.hintArrow = { from: grade.bestUci.slice(0, 2), to: grade.bestUci.slice(2, 4) };
  render();
}

// ---------------------------------------------------------------- openings

// Spaced repetition: right today comes back tomorrow, then in 3, 7 and 21 days.
const BOX_DAYS = [0, 1, 3, 7, 21];
const DAY = 86400000;
function promote(rec, right) {
  rec.box = right ? Math.min(BOX_DAYS.length - 1, (rec.box || 0) + 1) : 0;
  rec.due = Date.now() + BOX_DAYS[rec.box] * DAY;
}

let picked = null;

function renderOpenings() {
  const el = $("#openingList");
  el.innerHTML = "";
  for (const op of OPENINGS) {
    const rec = progress.openings[op.id];
    const days = rec ? Math.ceil((rec.due - Date.now()) / DAY) : 0;
    const b = document.createElement("button");
    b.className = "row-btn" + (picked === op ? " active" : "") + (rec && days > 0 ? " done" : "");
    b.innerHTML = `<span>${op.name}</span><small>${settings.style?.includes(op.id) ? "suits you, " : ""}${!rec ? (op.forWhite ? "as White" : "as Black") : days > 0 ? `known, back in ${days} day${days > 1 ? "s" : ""}` : "test yourself today"}</small>`;
    b.onclick = () => pickOpening(op);
    el.appendChild(b);
  }
}

// Picking one only shows it. Your game is not touched until you press a button.
function pickOpening(op) {
  picked = op;
  renderOpenings();
  $("#openingTitle").textContent = op.name;
  $("#openingWhy").innerHTML = `<b>The idea: ${OPENING_TALKS[op.id].rule}</b> ${op.why}`;
  $("#openingTools").hidden = false;
  $("#openingIdeas").innerHTML = op.ideas.map((i) => `<li>${i}</li>`).join("");
  const byPly = new Map();
  for (const d of OPENING_DEVIATIONS[op.id] || []) {
    if (!byPly.has(d.ply)) byPly.set(d.ply, new Map());
    byPly.get(d.ply).set(d.san, d);
  }
  const verdict = { equal: "just as good", sloppy: "a bit loose", inferior: "a mistake", blunder: "a blunder" };
  $("#openingBranches").innerHTML = byPly.size
    ? '<div class="label">If they do not play the book move</div>' +
      [...byPly].sort((a, b) => a[0] - b[0]).map(([ply, list]) =>
        `<div class="branch-head">Move ${Math.floor(ply / 2) + 1}, instead of ${[...list.values()][0].book}</div>` +
        [...list.values()].map((d) => `<div class="branch-line"><span>if ${d.san}</span><b>play ${d.reply}</b><span>${verdict[d.kind]}</span></div>`).join("")
      ).join("")
    : "";
  // On the phone the list is longer than the screen.
  if (isPhone.matches) $("#openingDetail").scrollIntoView({ block: "start" });
}

// From memory, no arrows. This is the one that counts towards knowing it.
function startTest(op) {
  if (!canLeave()) return;
  resetGame({ color: op.forWhite ? "w" : "b", test: { op, errors: 0 }, opp: { name: op.name, elo: "" } });
  coach("neutral", "From memory", `Play the ${op.name} without help. If you get stuck, make a guess and I will show you.`);
  render();
  stepTest();
}

async function stepTest() {
  const gen = S.gen;
  const { op, errors } = S.test;
  const at = S.game.history().length;
  if (at >= op.moves.length) {
    const rec = progress.openings[op.id] || { played: 0, box: 0 };
    rec.played++;
    promote(rec, errors === 0);
    progress.openings[op.id] = rec;
    saveProgress();
    renderOpenings();
    // The line is over, so carry on as a normal game from here.
    S.test = null;
    S.opp = { name: nearestBot(settings.elo).name, elo: settings.elo };
    coach("good", errors ? "Line finished" : "You know it", errors
      ? `${errors} slip${errors > 1 ? "s" : ""} this time. Test yourself again today. You can carry on against ${S.opp.name} from here.`
      : `All correct from memory. It comes back in ${BOX_DAYS[rec.box]} day${BOX_DAYS[rec.box] > 1 ? "s" : ""}. Carry on against ${S.opp.name} from here.`,
      errors ? { action: { label: "Test me again", run: () => startTest(op) } } : {});
    render();
    if (myTurn()) preAnalyse();
    else botTurn();
    return;
  }
  if (myTurn()) return;
  await sleep(500);
  if (S.gen !== gen) return;
  commit(S.game.move(op.moves[at]));
  render();
  stepTest();
}

function onTestMove(from, to, promotion) {
  const { op } = S.test;
  const want = op.moves[S.game.history().length];
  const probe = new Chess(S.game.fen());
  const mv = probe.move({ from, to, promotion });
  if (mv.san !== want) {
    S.test.errors++;
    playIllegal();
    const right = new Chess(S.game.fen()).move(want);
    S.guideArrow = { from: right.from, to: right.to };
    S.guideLabels = { [right.from]: right.from, [right.to]: right.to };
    coach("mistake", "Not the book move", `The ${op.name} plays ${want} here. Follow the yellow arrow. ${op.ideas[Math.floor(S.game.history().length / 2)] || ""}`);
    render();
    return;
  }
  commit(S.game.move(want));
  coach("good", "Correct", op.ideas[Math.floor((S.game.history().length - 1) / 2)] || `${want} is the book move.`);
  render();
  stepTest();
}

// A real game with the next move drawn on the board and said in words.
function startGuided(op) {
  if (!canLeave()) return;
  resetGame({
    color: op.forWhite ? "w" : "b", guided: { op, beyond: false, forced: null },
    opp: { name: nearestBot(settings.elo).name, elo: settings.elo },
  });
  coach("neutral", op.name, op.why);
  render();
  stepGuided();
}

const onBook = () => {
  const { op } = S.guided;
  return S.game.history().every((san, i) => san === op.moves[i]);
};
function syncGuide() {
  S.guided.beyond = !onBook();
  S.guided.forced = null;
}

function followGuide(mv, fenBefore) {
  const gd = S.guided;
  if (!gd || gd.beyond || onBook()) return;
  gd.beyond = true;
  const want = gd.op.moves[S.game.history().length - 1];
  if (!want) return;
  const w = new Chess(fenBefore).move(want);
  coach("inaccuracy", "That leaves the book", `The ${gd.op.name} plays ${want} here, because ${purposeOf(fenBefore, moveUci(w))}. Carry on, or take it back.`,
    { action: { label: "Take it back", run: takeBack } });
}

async function stepGuided() {
  const gen = S.gen;
  const gd = S.guided;
  const { op } = gd;
  const at = S.game.history().length;

  if (gd.beyond || at >= op.moves.length) {
    if (!gd.beyond) {
      gd.beyond = true;
      coach("good", "Book line finished", `That is the whole ${op.name} line. Press Test me when you want to try it from memory. The arrows carry on with the engine's moves.`);
    }
    if (!myTurn()) { botTurn(); return; }
    const fen = S.game.fen();
    if (gd.forced) {
      const d = gd.forced;
      gd.forced = null;
      showGuide(d.reply, `The answer to ${d.san}`, `Because ${purposeOf(fen, d.replyUci)}.`);
      preAnalyse();
      return;
    }
    const [best] = await analysed(fen);
    if (S.gen !== gen || S.game.fen() !== fen || !best) return;
    preAnalyse();
    showGuide(sanOf(fen, best.uci), "Engine suggestion", `Because ${purposeOf(fen, best.uci)}.`);
    return;
  }

  if (myTurn()) {
    showGuide(op.moves[at], "Play this move", op.ideas[Math.floor(at / 2)] || "");
    preAnalyse();
    return;
  }

  await sleep(500);
  if (S.gen !== gen) return;
  // Real opponents do not know your book. When asked to, the bot sometimes
  // plays one of the replies people really try, and you learn the answer.
  const options = settings.free ? (OPENING_DEVIATIONS[op.id] || []).filter((d) => d.ply === at) : [];
  const dev = options.length && Math.random() < 0.35 ? options[Math.floor(Math.random() * options.length)] : null;
  const mv = tryMove(S.game, dev ? dev.san : op.moves[at]);
  commit(mv);
  if (dev) {
    gd.beyond = true;
    gd.forced = dev;
    const verdict = { equal: "It is just as good.", sloppy: "It is slightly loose.", inferior: "It is a mistake.", blunder: "It is a blunder." }[dev.kind];
    coach("neutral", "They left the book", `${dev.san} instead of ${dev.book}. ${verdict} Your answer is ${dev.reply}.`);
  } else S.grades[at] = { tag: "book", san: mv.san, mine: false };
  render();
  stepGuided();
}

function showGuide(san, label, why) {
  const mv = new Chess(S.game.fen()).move(san);
  S.guideArrow = { from: mv.from, to: mv.to };
  S.guideLabels = { [mv.from]: mv.from, [mv.to]: mv.to };
  $("#guideIcon").src = `pieces/${mv.color}${mv.piece.toUpperCase()}.svg`;
  $("#guideLabel").textContent = `${label}: ${san}`;
  $("#guideWords").textContent = explainMove(mv);
  $("#guideWhy").textContent = why;
  $("#guideBox").hidden = false;
  drawBoard();
  if (voiceMode() === "all" && !isSpeaking()) say(`${explainMove(mv).replace(/[^.]$/, "$&.")} ${why}`);
}

function hideGuide() {
  S.guideArrow = null;
  S.guideLabels = null;
  // In guided play the card stays put between moves so the column never jumps.
  if (!S.guided) $("#guideBox").hidden = true;
}

// ---------------------------------------------------------------- lessons the coach talks through

const STEP_GAP = 450;
const bare = (san) => san.replace(/[+#]/g, "");

function startTalk(talk) {
  if (!canLeave()) return;
  if (inTactics()) switchTab("play");
  resetGame({ fen: talk.steps[0].fen, color: talk.color, talk: { ...talk, at: 0, run: 0, auto: true, asking: false }, opp: { name: "Coach", elo: "" } });
  talkGo(0);
}

// Shows one step: the board as it is by then, the words, and the arrows. Going
// back is the same thing with a smaller number, so nothing can get out of step.
async function talkGo(n) {
  const t = S.talk;
  const run = ++t.run;
  hush();
  t.at = n;
  t.asking = !!t.steps[n].ask;
  t.reply = null;
  const from = t.steps.findLastIndex((s, i) => i <= n && s.fen);
  const g = new Chess(t.steps[from].fen);
  let last = null;
  for (let i = from; i <= n; i++) {
    const s = t.steps[i];
    if (s.move) last = g.move(s.move);
    if (s.ask && i < n) last = g.move(s.ask[0]);
  }
  const step = t.steps[n];
  Object.assign(S, { game: g, startFen: t.steps[from].fen, lastMove: last ? { from: last.from, to: last.to } : null, hintArrow: null });
  Object.assign(S.review, { ply: null, game: null, arrow: null });
  clearSelection(S.board);
  if (step.move) playMove(g, last);
  coach("neutral", step.title || t.name, step.say);
  if (n === t.steps.length - 1 && t.done) t.done();
  render();
  if (t.steps[n + 1]) prepare(t.steps[n + 1].say);
  if (!await say(step.say) || S.talk !== t || t.run !== run || t.asking || !t.auto) return;
  await sleep(STEP_GAP);
  if (S.talk === t && t.run === run && t.auto && n < t.steps.length - 1) talkGo(n + 1);
}

// Your turn in a lesson.
async function onTalkMove(from, to, promotion) {
  const t = S.talk;
  const step = t.steps[t.at];
  const run = ++t.run;
  const mv = new Chess(S.game.fen()).move({ from, to, promotion });
  hush();
  if (!step.ask.some((a) => bare(a) === bare(mv.san))) {
    playIllegal();
    // Said once in words. The second time the arrow shows it.
    if (t.missed === t.at) {
      const w = new Chess(S.game.fen()).move(step.ask[0]);
      S.hintArrow = { from: w.from, to: w.to };
    }
    t.missed = t.at;
    const words = wrongWords(step, !!S.hintArrow);
    coach("inaccuracy", "Try again", words);
    render();
    say(words);
    return;
  }
  S.game.move(mv.san);
  S.lastMove = { from: mv.from, to: mv.to };
  S.hintArrow = null;
  t.asking = false;
  playMove(S.game, mv);
  coach("good", "Yes", step.right);
  render();
  if (!await say(step.right) || S.talk !== t || t.run !== run || !t.auto) return;
  await sleep(STEP_GAP);
  if (S.talk === t && t.run === run && t.auto && t.at < t.steps.length - 1) talkGo(t.at + 1);
}

const talkArrows = () => (S.talk.steps[S.talk.at].show || "").split(" ").filter(Boolean).map((a) => {
  const theirs = a[0] === "!";
  const uci = theirs ? a.slice(1) : a;
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), color: theirs ? "#e2483d" : "#81b64c", width: 0.14, opacity: 0.85 };
});

function renderTalkNav() {
  const t = S.talk;
  const end = t.at === t.steps.length - 1;
  $("#talkBack").disabled = t.at === 0;
  $("#talkBack").onclick = () => talkGo(t.at - 1);
  $("#talkPause").textContent = end ? "Again" : t.auto ? "Pause" : "Carry on";
  $("#talkPause").onclick = () => {
    if (end) return talkGo(0);
    t.auto = !t.auto;
    if (t.auto) return talkGo(t.asking || t.at === t.steps.length - 1 ? t.at : t.at + 1);
    t.run++;
    hush();
    render();
  };
  $("#talkNext").textContent = end ? t.next.label : "Next";
  $("#talkNext").onclick = () => (end ? t.next.run() : talkGo(t.at + 1));
  const btn = $("#retryBtn");
  show(btn, end && !!t.practise);
  if (end && t.practise) {
    btn.textContent = t.practise.label;
    btn.onclick = t.practise.run;
  }
}

// What a move does for you in the opening, in the coach's three goals.
function goalOf(mv) {
  if (/[kq]/.test(mv.flags)) return "Goal 3: castle";
  if ("nb".includes(mv.piece) && mv.from[1] === (mv.color === "w" ? "1" : "8")) return "Goal 2: get a piece out";
  if (mv.piece === "p" && "cde".includes(mv.to[0])) return "Goal 1: fight for the middle";
  return "Your move";
}

function explainOpening(op) {
  const t = OPENING_TALKS[op.id];
  const words = openingWords(op);
  const color = op.forWhite ? "w" : "b";
  const g = new Chess();
  const steps = [
    { fen: START_FEN, say: words.intro },
    { say: words.idea, title: "The idea" },
    ...op.moves.map((san, i) => {
      const mv = g.move(san);
      return { move: san, say: t.say[i][0], show: t.say[i][1], title: mv.color === color ? goalOf(mv) : "Their move" };
    }),
    { say: t.plan[0], show: t.plan[1], title: "What next" },
    { say: words.other, title: "If they play something else" },
  ];
  startTalk({ name: op.name, color, steps, next: { label: "Try it", run: () => startGuided(op) } });
}

const nextLesson = () => COURSE.find((l) => !progress.course[l.id]);

function startCourse(l) {
  const at = COURSE.indexOf(l);
  const after = COURSE[at + 1];
  const p = l.practise;
  startTalk({
    name: l.name, color: l.color, steps: l.steps,
    done: () => {
      progress.course[l.id] = Date.now();
      saveProgress();
      renderToday();
    },
    next: after ? { label: "Next lesson", run: () => startCourse(after) } : { label: "Play", run: () => startPractice({ elo: 400 }) },
    practise: !p ? null
      : p.motif ? { label: "Practise with puzzles", run: () => startLesson(LESSONS.find((x) => x.motif === p.motif)) }
      : p.endgame ? { label: "Practise it", run: () => startEndgame(ENDGAMES.find((x) => x.id === p.endgame)) }
      : p.style ? { label: "Find my opening", run: () => { switchTab("openings"); showMenu(true); askStyle(); } }
      : { label: `Try it against ${nearestBot(p.elo).name}`, run: () => startPractice({ elo: p.elo }) },
  });
}

function renderCourse() {
  const next = nextLesson();
  const done = COURSE.filter((l) => progress.course[l.id]).length;
  $("#courseBtn").textContent = !next ? "Start the lessons again" : done ? "Next lesson" : "Start from scratch";
  $("#courseBtn").onclick = () => startCourse(next || COURSE[0]);
  $("#courseList").replaceChildren(...COURSE.map((l, i) => {
    const b = document.createElement("button");
    const known = !!progress.course[l.id];
    b.className = "row-btn" + (known ? " done" : l === next ? " active" : "");
    b.innerHTML = `<span>${i + 1}. ${l.name}</span><small>${known ? "done" : l === next ? "next" : ""}</small>`;
    b.onclick = () => startCourse(l);
    return b;
  }));
}

// ---------------------------------------------------------------- which opening suits you

const answers = {};
function askStyle(at = 0) {
  const box = $("#styleBox");
  const q = STYLE[at];
  box.hidden = false;
  $("#styleBtn").setAttribute("aria-expanded", "true");
  const row = (text, note, run) => {
    const b = document.createElement("button");
    b.className = "row-btn";
    b.innerHTML = `<span>${text}</span><small>${note}</small>`;
    b.onclick = run;
    return b;
  };
  const words = (cls, text) => Object.assign(document.createElement("div"), { className: cls, textContent: text });
  const aloud = (text) => { if (voiceMode() === "all") say(text); };
  if (q) {
    box.replaceChildren(words("label", `Question ${at + 1} of ${STYLE.length}`), words("style-ask", q.ask),
      ...q.options.map(([id, text]) => row(text, "", () => { answers[q.id] = id; askStyle(at + 1); })));
    aloud(q.ask);
    return;
  }
  const fit = suitsYou(answers);
  settings.style = [fit.white[0], fit.black[0]];
  saveSettings();
  renderOpenings();
  const name = (id) => OPENINGS.find((o) => o.id === id);
  const part = (label, [id, why]) => [words("label", label), words("style-ask", name(id).name), words("hint-text", why), row("Explain it to me", "", () => explainOpening(name(id)))];
  box.replaceChildren(...part("As White", fit.white), ...part("As Black, when they start with the e pawn", fit.black),
    words("label", "As Black, when they start with the d pawn"), words("hint-text", fit.queen),
    row("Ask me again", "", () => askStyle(0)));
  aloud(fitWords(fit, (id) => name(id).name));
}

// ---------------------------------------------------------------- endgames

function startEndgame(eg) {
  if (!canLeave()) return;
  switchTab("play");
  resetGame({ fen: eg.fen, color: eg.fen.split(" ")[1], endgame: eg, opp: { name: "Defender", elo: 2000 } });
  coach("neutral", eg.name, eg.note);
  render();
  preAnalyse();
}

function finishEndgame(info) {
  const eg = S.endgame;
  const again = { action: { label: "Do it again", run: () => startEndgame(eg) } };
  if (info.result === "win") {
    progress.endgames[eg.id] = true;
    saveProgress();
    renderLessons();
    coach("good", eg.name + " done", "That is the technique. Do it again tomorrow so it sticks.", again);
  } else if (S.game.isStalemate()) {
    coach("mistake", "Stalemate, so a draw", "Their king had no legal move but was not in check. Always leave it one free square until you can give check.", again);
  } else coach("mistake", info.title, "This ending is winning for you, so it is worth another go. " + eg.note, again);
}

// ---------------------------------------------------------------- tactics

const LESSONS = [
  { motif: "Win material", name: "Take what they give you", why: "A free piece sits there and nobody takes it." },
  { motif: "Win a piece", name: "Spot the loose piece", why: "Their piece is not defended well enough." },
  { motif: "Mate in one", name: "Finish the job", why: "You had the win. Now see it." },
  { motif: "Forcing check", name: "Checks that win", why: "A check makes them react while you take something." },
  { motif: "Find the strong move", name: "The harder ideas", why: "Look for the move that creates a threat they cannot answer." },
];

function lessonStats(motif) {
  const indices = PUZZLES.map((p, i) => (p.motif === motif ? i : -1)).filter((i) => i >= 0);
  return { indices, total: indices.length, right: indices.filter((i) => progress.puzzles[i]?.right > 0).length };
}

const duePuzzles = () => Object.keys(progress.puzzles).map(Number).filter((i) => PUZZLES[i] && progress.puzzles[i].due <= Date.now());

let activeLesson = null;
function startLesson(lesson) {
  const st = lessonStats(lesson.motif);
  // Unsolved ones first, easiest first.
  const rank = (i) => (progress.puzzles[i]?.right > 0 ? 10000 : 0) + PUZZLES[i].rating;
  S.puzzleQueue = st.indices.sort((a, b) => rank(a) - rank(b));
  activeLesson = lesson;
  switchTab("tactics");
  nextPuzzle();
  renderLessons();
}

function renderLessons() {
  const row = (name, note, cls, run) => {
    const b = document.createElement("button");
    b.className = "row-btn " + cls;
    b.innerHTML = `<span>${name}</span><small>${note}</small>`;
    b.onclick = run;
    return b;
  };
  $("#lessonList").replaceChildren(...LESSONS.map((l) => {
    const st = lessonStats(l.motif);
    return row(l.name, `${st.right} of ${st.total}`, (activeLesson === l ? "active " : "") + (st.right === st.total ? "done" : ""), () => startLesson(l));
  }));
  $("#endgameList").replaceChildren(...ENDGAMES.map((eg) => {
    const done = progress.endgames[eg.id];
    return row(eg.name, done ? "Done" : "Play it", done ? "done" : "", () => startEndgame(eg));
  }));
}

function recordPuzzle(i, right) {
  const rec = progress.puzzles[i] || { seen: 0, right: 0, box: 0 };
  rec.seen++;
  if (right) rec.right++;
  promote(rec, right);
  progress.puzzles[i] = rec;
  saveProgress();
  renderLessons();
  renderToday();
}

function nextPuzzle() {
  if (!S.puzzleQueue.length) {
    activeLesson = null;
    // Near your own rating, so nobody clicks past ninety easy ones first.
    const target = loadRating();
    const far = (i) => Math.abs(PUZZLES[i].rating - target) + (progress.puzzles[i]?.right ? 500 : 0) + Math.random() * 150;
    S.puzzleQueue = PUZZLES.map((_, i) => [far(i), i]).sort((a, b) => a[0] - b[0]).slice(0, 20).map((x) => x[1]);
    renderLessons();
  }
  loadPuzzle(S.puzzleQueue.shift());
}

function loadPuzzle(index) {
  showMenu(false);
  stopPuzzleLine();
  closePromotion();
  const data = PUZZLES[index];
  const line = String(data.line || data.san).split(" ").filter(Boolean);
  // Your moves are the odd ones, so a line never ends on their reply.
  if (line.length % 2 === 0) line.pop();
  S.puzzle = { index, data, game: new Chess(data.fen), line, step: 0, done: false, busy: false, helped: false, lastMove: null };
  S.puzzleReview = { ply: null, game: null, arrow: null };
  clearSelection(S.puzzleBoard);
  const mate = data.motif === "Mate in one";
  $("#puzzleSide").className = "side-dot " + data.side;
  $("#puzzlePrompt").textContent = `${data.side === "white" ? "White" : "Black"} to move. ${mate ? "Checkmate in one." : "Find the best move."}`;
  $("#puzzleCount").textContent = `Level ${data.rating}`;
  const lesson = LESSONS.find((l) => l.motif === data.motif);
  puzzleSay("neutral", lesson.name, lesson.why + " Look at checks first, then captures, then threats.");
  drawPuzzleBoard();
}

function puzzleSay(kind, title, text) {
  $("#puzzleCard").className = "card coach puzzle-card " + kind;
  $("#puzzleTitle").textContent = title;
  $("#puzzleFeedback").textContent = text;
  hush();
  const mode = voiceMode();
  if (kind !== "neutral" && (mode === "all" || (mode === "mistakes" && kind === "blunder"))) say(`${title}. ${text}`);
}

function drawPuzzleBoard() {
  const pz = S.puzzle;
  if (!pz) return;
  const rv = S.puzzleReview;
  const g = rv.ply !== null ? rv.game : pz.game;
  S.puzzleBoard.render(g, {
    lastMove: rv.ply !== null ? rv.arrow : pz.lastMove,
    checkSquare: checkSquare(g),
    arrows: rv.ply === null && pz.clue ? [{ ...pz.clue, color: "#3aa0e8", width: 0.17 }] : [],
  });
  fillMoveList($("#puzzleMoves"), "puzzle");
  renderReviewBar("puzzle");
  $("#puzzleHint").disabled = pz.done;
  show($("#puzzleRetry"), pz.done && pz.failed);
  $("#puzzleScore").textContent = `Solved ${S.puzzlesSolved} this session`;
}

function onPuzzleSelect(sq) {
  const pz = S.puzzle;
  if (pz.done || pz.busy || S.puzzleReview.ply !== null) return;
  const piece = pz.game.get(sq);
  if (piece && piece.color === pz.game.turn()) {
    S.puzzleBoard.selected = sq;
    S.puzzleBoard.legal = pz.game.moves({ square: sq, verbose: true }).map((m) => m.to);
  }
  drawPuzzleBoard();
}

function onPuzzleMove(from, to) {
  const pz = S.puzzle;
  if (S.puzzleReview.ply !== null) { setReview(null, "puzzle"); return; }
  if (pz.done || pz.busy) return;
  chooseMove(pz.game, S.puzzleBoard, "#puzzleBoard", from, to, drawPuzzleBoard, applyPuzzleMove);
}

function puzzlePlay(pz, move) {
  const mv = pz.game.move(move);
  pz.lastMove = { from: mv.from, to: mv.to };
  pz.clue = null;
  playMove(pz.game, mv);
  return mv;
}

async function applyPuzzleMove(from, to, promotion) {
  const pz = S.puzzle;
  const fen = pz.game.fen();
  const want = pz.line[pz.step];
  const mv = puzzlePlay(pz, { from, to, promotion });
  pz.busy = true;
  drawPuzzleBoard();

  if (mv.san !== want) {
    // Many positions have more than one winning move, so ask the engine before
    // calling it wrong.
    const mateWanted = pz.data.motif === "Mate in one";
    let good = pz.game.isCheckmate() || !!PUZZLE_ALTS[pz.index]?.[pz.step]?.includes(mv.san);
    if (!good && !mateWanted && !pz.game.isGameOver()) {
      puzzleSay("neutral", "Checking your move", "That is not the move I had in mind. Let me see if it is just as good.");
      const a = await S.engine.analyse(fen);
      const b = await S.engine.analyse(pz.game.fen());
      if (S.puzzle !== pz) return;
      good = a.moves.length > 0 && b.moves.length > 0 && lossBetween(a.moves[0].score, -b.moves[0].score) <= 60;
    }
    if (good) { puzzleDone(pz, true, `${mv.san} works just as well as ${want}.`); return; }
    await sleep(600);
    if (S.puzzle !== pz) return;
    pz.game.undo();
    puzzlePlay(pz, want);
    puzzleDone(pz, false, `You played ${mv.san}. The move was ${want}, because ${purposeOf(fen, moveUci(pz.game.history({ verbose: true }).pop()))}.`);
    return;
  }

  pz.step++;
  if (pz.step >= pz.line.length) { puzzleDone(pz, true, pz.data.whyWorks); return; }
  puzzleSay("good", "Right", "Now watch their reply and find the next move.");
  await sleep(700);
  if (S.puzzle !== pz) return;
  puzzlePlay(pz, pz.line[pz.step]);
  pz.step++;
  pz.busy = false;
  drawPuzzleBoard();
}

function puzzleDone(pz, right, text) {
  pz.done = true;
  pz.busy = false;
  pz.failed = !right;
  if (!pz.counted) recordPuzzle(pz.index, right && !pz.helped);
  if (right) S.puzzlesSolved++;
  if (!right) playIllegal();
  puzzleSay(right ? "good" : "blunder", right ? "Solved" : "Not this time",
    text + (right && pz.helped ? " You used a clue, so this one comes back later." : ""));
  drawPuzzleBoard();
}

// Practice only: the first answer already counted.
function retryPuzzle() {
  const { index } = S.puzzle;
  loadPuzzle(index);
  S.puzzle.counted = true;
}

function puzzleClue() {
  const pz = S.puzzle;
  if (pz.done || pz.busy) return;
  const mv = new Chess(pz.game.fen()).move(pz.line[pz.step]);
  // First press names the piece, second press shows the move.
  if (pz.clueStep === pz.step) pz.clue = { from: mv.from, to: mv.to };
  pz.clueStep = pz.step;
  pz.helped = true;
  S.puzzleBoard.selected = mv.from;
  S.puzzleBoard.legal = pz.game.moves({ square: mv.from, verbose: true }).map((m) => m.to);
  puzzleSay("inaccuracy", "Clue", pz.clue ? `Follow the arrow: ${mv.san}.` : `Look at your ${PIECE_WORD[mv.piece]} on ${mv.from}. Press again to see the move.`);
  drawPuzzleBoard();
}

let lineTimer = null;
function stopPuzzleLine() {
  clearInterval(lineTimer);
  lineTimer = null;
}

function showPuzzleLine() {
  const old = S.puzzle;
  if (old.busy) return;
  if (!old.done && !old.counted) recordPuzzle(old.index, false);
  loadPuzzle(old.index);
  const pz = S.puzzle;
  pz.counted = pz.done = pz.failed = true;
  puzzleSay("neutral", "Watch it play out", pz.data.whyWorks);
  const sans = String(pz.data.line || pz.data.san).split(" ").filter(Boolean);
  drawPuzzleBoard();
  lineTimer = setInterval(() => {
    if (S.puzzle !== pz || !sans.length) { stopPuzzleLine(); return; }
    puzzlePlay(pz, sans.shift());
    drawPuzzleBoard();
  }, 1000);
}

// ---------------------------------------------------------------- the tasks card

function renderToday() {
  const recs = Object.values(progress.puzzles);
  const solved = recs.filter((r) => r.right > 0).length;
  const seen = recs.reduce((a, r) => a + r.seen, 0);
  const right = recs.reduce((a, r) => a + r.right, 0);
  const due = duePuzzles();
  const next = LESSONS.find((l) => { const s = lessonStats(l.motif); return s.right < s.total; });
  const btn = $("#todayBtn");
  if (due.length) {
    $("#todayLine").textContent = `${due.length} puzzle${due.length > 1 ? "s" : ""} from before ${due.length > 1 ? "are" : "is"} due. Doing them again is how they stick.`;
    btn.textContent = "Review them";
    btn.onclick = () => { S.puzzleQueue = duePuzzles(); activeLesson = null; switchTab("tactics"); nextPuzzle(); };
  } else if (next) {
    $("#todayLine").textContent = `Next up: ${next.name}. ${next.why}`;
    btn.textContent = "Practise this";
    btn.onclick = () => startLesson(next);
  } else {
    $("#todayLine").textContent = "Every lesson is done. Play a ranked game and review it.";
    btn.textContent = "Go to ranked";
    btn.onclick = () => setPanelMode(true);
  }
  $("#todayStats").textContent = `${solved} of ${PUZZLES.length} puzzles solved` + (seen ? `, ${Math.round((right / seen) * 100)}% right` : "");
  renderCourse();
  const lessonNow = nextLesson();
  $("#tasksHint").textContent = lessonNow ? "Next: " + lessonNow.name : due.length ? `${due.length} puzzles due` : next ? "Next: " + next.name : "All lessons done";

  const n = todaysBlunders().length;
  show($("#blunderBtn"), n > 0);
  $("#blunderBtn").textContent = `Fix today's ${n} mistake${n > 1 ? "s" : ""}`;

  const games = progress.games.slice(-14);
  show($("#trendBox"), games.length > 0);
  const peak = Math.max(1, ...games.map((g) => g.b));
  $("#trendBars").innerHTML = games.map((g) =>
    `<div class="trend-bar ${g.b >= 3 ? "bad" : g.b ? "mid" : ""}" style="height:${Math.max(4, (g.b / peak) * 42)}px" title="${g.b} blunders in ${g.n} moves"></div>`).join("");

  const rating = loadRating();
  const i = SKILL_LADDER.findLastIndex((s) => rating >= s.from);
  const step = SKILL_LADDER[Math.max(0, i)], up = SKILL_LADDER[i + 1];
  $("#ladderBox").innerHTML =
    `<div class="ladder-head">Rating ${rating}: ${step.name}</div><div class="ladder-focus">${step.focus}</div>` +
    `<ul class="ladder-drills">${step.drills.map((d) => `<li>${d}</li>`).join("")}</ul>` +
    (up ? `<div class="ladder-next">Next at ${up.from}: ${up.name}</div>` : "");
}

// ---------------------------------------------------------------- the panel

// On a phone the board and the menus are separate pages; on a computer both show.
const isPhone = matchMedia("(max-width: 700px)");
const canHover = matchMedia("(hover: hover)");
let learnPage = "openings";
const showMenu = (on) => {
  document.body.classList.toggle("menu", on);
  $("main").scrollTop = 0;
};
const newGame = () => {
  if (!isPhone.matches) return startFromPanel();
  switchTab("play");
  showMenu(true);
};

function switchTab(name) {
  // The phone keeps these three under one Learn tab.
  const learn = ["openings", "tactics", "mistakes"].includes(name);
  if (learn) learnPage = name;
  document.body.classList.toggle("learn", learn);
  $$("[data-learn]").forEach((b) => b.classList.toggle("active", b.dataset.learn === name));
  $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
  document.body.classList.toggle("tactics", name === "tactics");
  closePromotion();
  if (name === "tactics") drawPuzzleBoard();
}

function setPanelMode(ranked) {
  settings.ranked = ranked;
  saveSettings();
  renderPanel();
}

// The panel sets up the NEXT game. The one on the board carries on.
function renderPanel() {
  const { ranked, elo } = settings;
  $("#modePractice").classList.toggle("active", !ranked);
  $("#modeRanked").classList.toggle("active", ranked);
  $("#rankedBox").hidden = !ranked;
  $("#practiceBox").hidden = ranked;
  $("#sideField").hidden = ranked;
  $("#ratingValue").textContent = loadRating();
  const bot = nearestBot(elo);
  $$(".bot-item").forEach((b) => b.classList.toggle("active", +b.dataset.elo === bot.elo));
  $("#botNote").textContent = bot.note;
  $("#eloSlider").value = elo;
  $("#eloLabel").textContent = elo;
  $("#playBtn").textContent = ranked ? `Play ranked against ${nearestBot(loadRating()).name}` : `Play ${bot.name}, ${elo}`;
  $("#sideSelect").value = settings.side;
  $("#timeSelect").value = settings.time;
}

function pickElo(elo) {
  settings.elo = elo;
  saveSettings();
  renderPanel();
}

// ---------------------------------------------------------------- settings

function applyLooks() {
  Object.assign(document.documentElement.dataset, { board: settings.board, accent: settings.accent, backdrop: settings.backdrop });
  for (const k of ["coords", "dots", "evalbar"]) document.body.classList.toggle("no-" + k, !settings[k]);
  setSound({ on: settings.sound, volume: settings.volume, tone: settings.tone });
  setVoice({ mode: settings.voice, pace: settings.pace, chosen: settings.voiceName });
  for (const group of $$("[data-setting]")) {
    for (const b of group.children) b.setAttribute("aria-pressed", String(b.dataset.value === settings[group.dataset.setting]));
  }
  for (const box of $$("[data-toggle]")) box.checked = settings[box.dataset.toggle];
  $("#soundToggle").checked = settings.sound;
  $("#volumeSlider").value = settings.volume;
  $("#volumeLabel").textContent = settings.volume;
}

function wireSettings() {
  const box = $("#settingsBox");
  const change = (key, value) => {
    settings[key] = value;
    saveSettings();
    applyLooks();
  };
  $("#settingsBtn").onclick = () => box.showModal();
  $("#settingsClose").onclick = () => box.close();
  // A press outside the box closes it.
  box.onpointerdown = (e) => {
    const r = box.getBoundingClientRect();
    if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close();
  };
  for (const group of $$("[data-setting]")) {
    group.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      change(group.dataset.setting, b.dataset.value);
      if (group.dataset.setting === "tone") playSample("move");
      if (/voice|pace/.test(group.dataset.setting) && settings.voice !== "off") say("This is how I sound.");
    };
  }
  for (const t of $$("[data-toggle]")) t.onchange = () => { change(t.dataset.toggle, t.checked); if (t.checked && t.dataset.toggle === "sound") playSample("move"); };
  $("#volumeSlider").oninput = (e) => change("volume", +e.target.value);
  $("#volumeSlider").onchange = () => playSample("move");
  $("#soundTest").onclick = (e) => { if (e.target.dataset.sound) playSample(e.target.dataset.sound); };
  $("#settingsReset").onclick = () => {
    Object.assign(settings, LOOKS, { sound: true });
    saveSettings();
    applyLooks();
  };
  applyLooks();

  const pick = $("#voiceSelect");
  const list = () => {
    const all = voices();
    pick.replaceChildren(new Option("Natural coach", ""), ...all.map((v) => new Option(v.name.replace(/^Microsoft /, "").replace(/ - .*/, ""), v.name)));
    pick.value = all.some((v) => v.name === settings.voiceName) ? settings.voiceName : "";
  };
  list();
  if (window.speechSynthesis) speechSynthesis.addEventListener?.("voiceschanged", list);
  pick.onchange = () => { change("voiceName", pick.value); say("This is how I sound."); };
  startVoice((on) => $("#sayBtn").classList.toggle("on", on));
  $("#sayBtn").onclick = () => (isSpeaking() ? hush() : S.talk ? talkGo(S.talk.at) : sayCard(true));
}

function wireShell() {
  const shell = window.chessShell;
  if (!shell) { show($(".window-buttons"), false); return; }
  $("#winClose").onclick = shell.close;
  $("#winMin").onclick = shell.minimise;
  const max = $("#winMax");
  max.onclick = shell.maximise;
  const one = max.querySelector("svg").innerHTML;
  const two = '<rect x="1.2" y="3.4" width="5.4" height="5.4" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M3.6 3.2V2.2a1 1 0 0 1 1-1h3.2a1 1 0 0 1 1 1v3.2a1 1 0 0 1-1 1h-1" fill="none" stroke="currentColor" stroke-width="1.2"/>';
  shell.onState((full) => {
    max.querySelector("svg").innerHTML = full ? two : one;
    max.title = full ? "Make the window smaller" : "Fill the screen";
    max.setAttribute("aria-label", max.title);
  });
}

function wire() {
  wireShell();
  $$(".tab").forEach((t) => (t.onclick = () => { switchTab(t.dataset.tab); showMenu(true); }));
  $("#learnTab").onclick = () => { switchTab(learnPage); showMenu(true); };
  $$("[data-learn]").forEach((b) => (b.onclick = () => { switchTab(b.dataset.learn); showMenu(true); }));
  $("#boardTab").onclick = () => { closePromotion(); showMenu(false); };

  $("#newGame").onclick = () => (S.branch ? endBranch() : newGame());
  $("#toSummary").onclick = () => setReview(null);
  $("#bestMoves").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.watch) watchLine(b.dataset.watch);
    else if (b.dataset.key) {
      S.watch++;
      hush();
      showStep(b.dataset.key, +b.dataset.n);
      if (voiceMode() !== "off") say(S.what.caption);
    }
  };
  $("#playBtn").onclick = startFromPanel;
  $("#undoBtn").onclick = takeBack;
  $("#hintBtn").onclick = hint;
  $("#resignBtn").onclick = resign;
  $("#flipBtn").onclick = () => {
    S.board.setFlipped(!S.board.flipped);
    $("#evalBar").classList.toggle("flipped", S.board.flipped);
    render();
  };
  $("#showMeBtn").onclick = showMe;
  $("#threatBtn").onclick = explainThreats;
  $("#deeperBtn").onclick = lookDeeper;

  // A rematch is the same bot with the colours swapped.
  $("#rematchBtn").onclick = () => S.ranked ? startRanked()
    : S.endgame ? startEndgame(S.endgame)
    : startPractice({ color: S.playerColor === "w" ? "b" : "w", elo: S.opp.elo });
  $("#newGameBtn").onclick = newGame;
  $("#analyseBtn").onclick = reviewGame;
  $("#reviewBtn").onclick = () => { S.cardClosed = true; render(); };

  for (const bar of $$(".review-bar")) {
    for (const b of bar.querySelectorAll("button")) b.onclick = () => stepReview(bar.dataset.review, b.dataset.act);
  }
  window.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|SELECT)$/.test(e.target.tagName) || $(".promo-picker") || $("#settingsBox").open) return;
    const act = { ArrowLeft: "prev", ArrowRight: "next", Home: "start", End: "end" }[e.key];
    if (!act) return;
    e.preventDefault();
    stepReview(inTactics() ? "puzzle" : "game", act);
  });

  $("#botList").replaceChildren(...BOT_ROSTER.map((b) => {
    const d = document.createElement("button");
    d.className = "bot-item";
    d.dataset.elo = b.elo;
    d.innerHTML = `<span class="bot-elo">${b.elo}</span><b>${b.name}</b>`;
    d.title = b.tag;
    d.onclick = () => pickElo(b.elo);
    return d;
  }));
  $("#eloSlider").oninput = (e) => pickElo(+e.target.value);
  $("#sideSelect").onchange = (e) => { settings.side = e.target.value; saveSettings(); };
  $("#timeSelect").onchange = (e) => { settings.time = e.target.value; saveSettings(); };
  $("#modePractice").onclick = () => setPanelMode(false);
  $("#modeRanked").onclick = () => setPanelMode(true);

  for (const [id, key] of [["threats", "threats"], ["arrows", "arrows"], ["preview", "preview"], ["sound", "sound"]]) {
    const box = $(`#${id}Toggle`);
    box.checked = settings[key];
    box.onchange = () => {
      settings[key] = box.checked;
      saveSettings();
      applyLooks();
      render();
    };
  }
  wireSettings();

  $("#tasksToggle").onclick = () => {
    const body = $("#tasksBody");
    body.hidden = !body.hidden;
    $("#tasksToggle").setAttribute("aria-expanded", String(!body.hidden));
  };
  $("#blunderBtn").onclick = () => startDrill(todaysBlunders().reverse());

  $("#freeOpponent").checked = settings.free;
  $("#freeOpponent").onchange = (e) => { settings.free = e.target.checked; saveSettings(); };
  $("#explainBtn").onclick = () => explainOpening(picked);
  $("#styleBtn").onclick = () => {
    if ($("#styleBox").hidden) return askStyle();
    $("#styleBox").hidden = true;
    $("#styleBtn").setAttribute("aria-expanded", "false");
  };
  $("#practiseBtn").onclick = () => startGuided(picked);
  $("#testBtn").onclick = () => startTest(picked);

  $("#drillStart").onclick = () => startDrill(drillOrder().slice(0, 20));
  // Two presses, because there is no getting them back.
  $("#clearMistakes").onclick = (e) => {
    const b = e.currentTarget;
    if (b.dataset.sure) {
      mistakes = [];
      saveMistakes();
      renderMistakes();
      renderToday();
    }
    b.dataset.sure = b.dataset.sure ? "" : "1";
    b.textContent = b.dataset.sure ? "Press again to clear" : "Clear all";
    setTimeout(() => { b.dataset.sure = ""; b.textContent = "Clear all"; }, 3000);
  };

  $("#puzzleNext").onclick = nextPuzzle;
  $("#puzzleRetry").onclick = retryPuzzle;
  $("#puzzleHint").onclick = puzzleClue;
  $("#puzzleLine").onclick = showPuzzleLine;
}

function resetPreview() {
  S.preview.setFlipped(S.board.flipped);
  S.preview.render(S.game, { coords: false });
  $("#previewCaption").textContent = "Pick up a piece and hover over a square to see what would happen.";
}

// Hovering a square with a piece in hand shows the board after that move.
function wirePreview() {
  S.preview = new BoardView($("#previewBoard"), $("#previewOverlay"), { interactive: false });
  S.preview.render(new Chess(), { coords: false });
  $("#board").addEventListener("mouseover", (e) => {
    const cell = e.target.closest(".sq");
    if (!cell || !settings.preview || blind() || !S.board.selected || !S.board.legal.includes(cell.dataset.square)) return;
    const after = new Chess(S.game.fen());
    const uci = S.board.selected + cell.dataset.square;
    const mv = tryMove(after, uci) || tryMove(after, uci + "q");
    if (!mv) return;
    if (S.preview.flipped !== S.board.flipped) S.preview.setFlipped(S.board.flipped);
    S.preview.render(after, { lastMove: { from: mv.from, to: mv.to }, coords: false });
    const lost = inLesson() || exploring() ? [] : inDanger(after, mv.color);
    $("#previewCaption").textContent = after.isCheckmate() ? `${mv.san} is checkmate.`
      : lost.length ? `After ${mv.san}, they can win your ${PIECE_WORD[lost[0].type]} on ${lost[0].square}.`
      : `After ${mv.san}, all your pieces are safe.`;
    if (inLesson() || exploring()) $("#previewCaption").textContent = `The board after ${mv.san}.`;
  });
}

async function boot() {
  S.board = new BoardView($("#board"), $("#overlay"), { onMove, onSelect });
  S.puzzleBoard = new BoardView($("#puzzleBoard"), $("#puzzleOverlay"), { onMove: onPuzzleMove, onSelect: onPuzzleSelect });
  S.bots = new Engine();
  const saved = store.get(KEY.current, null);
  wire();
  wirePreview();
  renderPanel();
  renderOpenings();
  renderMistakes();
  renderGames();
  renderLessons();
  renderToday();
  nextPuzzle();
  setInterval(tickClock, 100);
  try {
    const native = window.chessShell && window.chessShell.engine;
    const strong = native ? { native } : window.phoneEngine ? { url: window.phoneEngine } : null;
    S.engine = strong ? new Engine(strong) : S.bots;
    try {
      await S.engine.init();
    } catch (e) {
      if (!strong) throw e;
      console.error("Stockfish 19 did not start, using the built-in engine", e);
      S.engine = S.bots;
    }
    await S.bots.init();
    $("#engineStatus").textContent = "";
    if (location.search.includes("test=1")) window.__test = { S, settings, progress, render, preAnalyse, checkEnd, startPractice, startRanked, loadPuzzle, COURSE, startCourse, explainOpening, mistakes: () => mistakes };
    document.addEventListener("visibilitychange", () => { if (document.hidden) keepCurrent(); });
    try {
      if (saved && saved.moves.length) resumeGame(saved);
      else startPractice();
    } catch (e) {
      console.error("could not reopen the last game", e);
      S.ranked = false;
      startPractice();
    }
  } catch (e) {
    console.error(e);
    $("#engineStatus").textContent = "The engine did not start. Close and reopen Tichess.";
    $("#engineStatus").classList.add("bad");
  }
}

boot();
