// Talks to Stockfish. There are two of them:
//   the coach  Stockfish 19, a real program run by the desktop shell. Its word is
//              what gets taught, so it has to be right.
//   the bots   an older, weaker build that runs inside the page. Bot ratings were
//              measured with it, so it must not be swapped.
// On the phone the coach is the same Stockfish 19, built to run inside the page (url).
// Without either (a plain browser) the old page build does both jobs.
//
// The WASM build only starts listening partway through its own startup, so
// commands posted in a burst before then are silently dropped. Everything here
// therefore waits for the engine's own acknowledgement before moving on.

// Whichever limit is reached first ends the search.
const LIMITS = {
  native: { coach: "depth 20 movetime 700", review: "depth 18 movetime 300", deep: "depth 40 movetime 4000" },
  page: { coach: "depth 14", review: "depth 12", deep: "depth 18" },
};

export class Engine {
  constructor({ native = null, url = null } = {}) {
    this.native = native;
    this.strong = !!(native || url);
    if (native) native.start((line) => this._onMessage(line));
    else {
      this.worker = new Worker(url || "vendor/stockfish.wasm.js");
      this.worker.onmessage = (e) => this._onMessage(e.data);
      this.worker.onerror = (e) => console.error("engine worker error", e);
    }

    this._infos = new Map();
    this._resolve = null;
    this._onUciok = null;
    this._onReady = null;
    this._queue = Promise.resolve();
    this.ready = null;
  }

  _post(cmd) {
    if (this.native) this.native.send(cmd);
    else this.worker.postMessage(cmd);
  }

  _onMessage(data) {
    const line = typeof data === "string" ? data : (data && data.data) || "";
    if (!line) return;

    if (line === "uciok") {
      const cb = this._onUciok;
      this._onUciok = null;
      if (cb) cb();
      return;
    }
    if (line === "readyok") {
      const cb = this._onReady;
      this._onReady = null;
      if (cb) cb();
      return;
    }
    if (line.startsWith("info") && line.includes(" pv ")) {
      this._parseInfo(line);
      return;
    }
    if (line.startsWith("bestmove")) {
      const best = line.split(" ")[1];
      const result = [...this._infos.values()].sort((a, b) => a.rank - b.rank);
      this._infos = new Map();
      const resolve = this._resolve;
      this._resolve = null;
      if (resolve) resolve({ moves: result, bestmove: best });
    }
  }

  _parseInfo(line) {
    const depth = matchNum(line, / depth (\d+)/);
    const rank = matchNum(line, / multipv (\d+)/) ?? 1;
    const cp = matchNum(line, / score cp (-?\d+)/);
    const mate = matchNum(line, / score mate (-?\d+)/);
    const pvPart = line.split(" pv ")[1];
    if (!pvPart) return;
    const pv = pvPart.trim().split(/\s+/);
    const prev = this._infos.get(rank);
    if (prev && prev.depth > (depth ?? 0)) return;
    this._infos.set(rank, {
      rank,
      depth: depth ?? 0,
      uci: pv[0],
      pv,
      cp: cp ?? null,
      mate: mate ?? null,
      score: mate !== null && mate !== undefined
        ? (mate > 0 ? 100000 - mate * 100 : -100000 - mate * 100)
        : (cp ?? 0),
    });
  }

  _waitFor(name) {
    return new Promise((resolve, reject) => {
      const key = name === "uciok" ? "_onUciok" : "_onReady";
      const timer = setTimeout(() => {
        if (this[key]) this[key] = null;
        reject(new Error("engine did not send " + name));
      }, this.native ? 10000 : 30000); // the phone has 95 MB to load first
      this[key] = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async isReady() {
    const p = this._waitFor("readyok");
    this._post("isready");
    await p;
  }

  init() {
    if (!this.ready) {
      this.ready = (async () => {
        const p = this._waitFor("uciok");
        this._post("uci");
        await p;
        if (this.strong) {
          if (this.native) this._post("setoption name Threads value 2");
          this._post("setoption name Hash value 64");
          await this.isReady();
          return;
        }
        // Do not set Threads on the page build: it advertises min 1 max 1 but
        // setting it at all makes the engine stop answering. Hash is capped
        // at 16 MB. Both were confirmed by direct experiment.
        this._post("setoption name Hash value 16");
        await this.isReady();
      })();
    }
    return this.ready;
  }

  // Cuts short whatever is running, then waits its turn. Two of these at once
  // used to overwrite each other's reply and hang.
  newGame() {
    const run = async () => {
      await this.init();
      this._post("ucinewgame");
      await this.isReady();
    };
    if (this._resolve) this.stop();
    const p = this._queue.then(run, run);
    this._queue = p.catch(() => {});
    return p;
  }

  // Resolves to { moves: [{uci, cp, mate, score, pv, rank}], bestmove }
  // level is how hard the coach looks; depth is for the bots.
  analyse(fen, { level = "coach", depth = null, multipv = 1 } = {}) {
    const go = depth ? `depth ${depth}` : LIMITS[this.strong ? "native" : "page"][level];
    const run = async () => {
      await this.init();
      return new Promise((resolve) => {
        this._infos = new Map();
        this._resolve = resolve;
        this._post(`setoption name MultiPV value ${multipv}`);
        this._post(`position fen ${fen}`);
        this._post("go " + go);
      });
    };
    const p = this._queue.then(run, run);
    this._queue = p.catch(() => {});
    return p;
  }

  stop() {
    this._post("stop");
  }
}

function matchNum(line, re) {
  const m = line.match(re);
  return m ? parseInt(m[1], 10) : null;
}
