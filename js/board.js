// Board rendering, interaction and the arrow overlay.

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

export class BoardView {
  constructor(boardEl, overlayEl, { flipped = false, onMove, onSelect, interactive = true } = {}) {
    this.el = boardEl;
    this.overlay = overlayEl;
    this.flipped = flipped;
    this.interactive = interactive;
    this.onMove = onMove || (() => {});
    this.onSelect = onSelect || (() => {});
    this.selected = null;
    this.legal = [];
    this._drag = null;

    if (interactive) {
      this.el.addEventListener("pointerdown", (e) => this._down(e));
      window.addEventListener("pointermove", (e) => this._move(e));
      window.addEventListener("pointerup", (e) => this._up(e));
    }

    this._buildSquares();
  }

  _buildSquares() {
    this.el.innerHTML = "";
    this.squares = {};
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = this._squareAt(r, c);
        const d = document.createElement("div");
        d.className = "sq " + (((r + c) % 2 === 0) ? "light" : "dark");
        d.dataset.square = sq;
        this.el.appendChild(d);
        this.squares[sq] = d;
      }
    }
  }

  _squareAt(row, col) {
    const f = this.flipped ? 7 - col : col;
    const rk = this.flipped ? row + 1 : 8 - row;
    return FILES[f] + rk;
  }

  _rowCol(sq) {
    const f = FILES.indexOf(sq[0]);
    const rk = parseInt(sq[1], 10);
    const col = this.flipped ? 7 - f : f;
    const row = this.flipped ? rk - 1 : 8 - rk;
    return [row, col];
  }

  setFlipped(v) {
    this.flipped = v;
    this._buildSquares();
  }

  render(game, state = {}) {
    const grid = game.board();
    const checkSq = state.checkSquare || null;
    const hanging = new Set(state.hanging || []);
    const loose = new Set(state.loose || []);

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = this._squareAt(r, c);
        const cell = this.squares[sq];
        const piece = grid[this.flipped ? 7 - r : r][this.flipped ? 7 - c : c];

        cell.className = "sq " + (((r + c) % 2 === 0) ? "light" : "dark");
        cell.innerHTML = "";

        if (state.lastMove && (sq === state.lastMove.from || sq === state.lastMove.to)) {
          cell.classList.add("hl-last");
        }
        if (sq === checkSq) cell.classList.add("hl-check");
        if (hanging.has(sq)) cell.classList.add("hl-hanging");
        if (loose.has(sq)) cell.classList.add("hl-loose");
        if (sq === this.selected) cell.classList.add("hl-sel");

        if (piece) {
          const img = document.createElement("img");
          img.className = "piece";
          img.draggable = false;
          img.src = `pieces/${piece.color}${piece.type.toUpperCase()}.svg`;
          img.alt = piece.color + piece.type;
          cell.appendChild(img);
        }

        if (this.legal.includes(sq)) {
          const marker = document.createElement("div");
          marker.className = piece ? "cap-ring" : "move-dot";
          cell.appendChild(marker);
        }

        // A square name written straight onto the board. Used by the opening
        // guide so you can see "this square is g1" instead of reading it off
        // the edge.
        const badge = state.labels && state.labels[sq];
        if (badge) {
          const b = document.createElement("span");
          b.className = "sq-badge";
          b.textContent = badge;
          cell.appendChild(b);
        }

        // How good the move was, on the corner of the piece that made it.
        if (state.grade && state.lastMove && sq === state.lastMove.to) {
          const g = document.createElement("i");
          g.className = `tag tag-${state.grade.tag} board-tag`;
          g.title = state.grade.label;
          g.textContent = state.grade.symbol;
          cell.appendChild(g);
        }

        if (state.coords !== false) {
          if (c === 0) {
            const lab = document.createElement("span");
            lab.className = "coord rank";
            lab.textContent = sq[1];
            cell.appendChild(lab);
          }
          if (r === 7) {
            const lab = document.createElement("span");
            lab.className = "coord file";
            lab.textContent = sq[0];
            cell.appendChild(lab);
          }
        }
      }
    }

    this._drawArrows(state.arrows || []);
  }

  _drawArrows(arrows) {
    const NS = "http://www.w3.org/2000/svg";
    this.overlay.innerHTML = "";
    this.overlay.setAttribute("viewBox", "0 0 8 8");
    for (const a of arrows) {
      const [r1, c1] = this._rowCol(a.from);
      const [r2, c2] = this._rowCol(a.to);
      const x1 = c1 + 0.5, y1 = r1 + 0.5;
      const x2 = c2 + 0.5, y2 = r2 + 0.5;
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      const ux = dx / len, uy = dy / len;
      const head = 0.34;
      const bx = x2 - ux * head, by = y2 - uy * head;

      const line = document.createElementNS(NS, "line");
      line.setAttribute("x1", x1); line.setAttribute("y1", y1);
      line.setAttribute("x2", bx); line.setAttribute("y2", by);
      line.setAttribute("stroke", a.color || "#e8b13a");
      line.setAttribute("stroke-width", a.width || 0.13);
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("opacity", a.opacity ?? 0.9);
      this.overlay.appendChild(line);

      const px = -uy, py = ux;
      const w = 0.19;
      const poly = document.createElementNS(NS, "polygon");
      poly.setAttribute("points", [
        `${x2},${y2}`,
        `${bx + px * w},${by + py * w}`,
        `${bx - px * w},${by - py * w}`,
      ].join(" "));
      poly.setAttribute("fill", a.color || "#e8b13a");
      poly.setAttribute("opacity", a.opacity ?? 0.9);
      this.overlay.appendChild(poly);
    }
  }

  _squareFromEvent(e) {
    const rect = this.el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    const col = Math.floor(x * 8);
    const row = Math.floor(y * 8);
    return this._squareAt(row, col);
  }

  _down(e) {
    if (e.button !== 0) return;
    const sq = this._squareFromEvent(e);
    if (!sq) return;
    this.onSelect(sq);
    const cell = this.squares[sq];
    const img = cell && cell.querySelector(".piece");
    if (img && this.selected === sq) {
      this._drag = { sq, img };
      img.classList.add("dragging");
    }
  }

  _move(e) {
    if (!this._drag) return;
    const rect = this.el.getBoundingClientRect();
    const size = rect.width / 8;
    const img = this._drag.img;
    img.style.position = "fixed";
    img.style.width = size + "px";
    img.style.height = size + "px";
    img.style.left = e.clientX - size / 2 + "px";
    img.style.top = e.clientY - size / 2 + "px";
  }

  _up(e) {
    if (e.button !== 0) return;
    if (!this._drag) {
      const sq = this._squareFromEvent(e);
      // Pressing one of your own pieces selects it on the way down, so there is
      // only a move to make when something was selected and this is elsewhere.
      if (sq && this.selected && sq !== this.selected) this.onMove(this.selected, sq);
      return;
    }
    const from = this._drag.sq;
    const img = this._drag.img;
    img.classList.remove("dragging");
    img.style.position = "";
    img.style.left = "";
    img.style.top = "";
    img.style.width = "";
    img.style.height = "";
    this._drag = null;
    const to = this._squareFromEvent(e);
    if (to && to !== from) this.onMove(from, to);
  }
}
