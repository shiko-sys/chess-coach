// Trainer step 30 (phase 10): the logic of Review > Plans (ui/js/screens/plans.js), apart from the screen so that
// tests/js can check it: a model game's positions from its moves (the page has no chess program: a legal move only
// moves pieces), a structure's picture with a route's piece on it, the quiz's verdict and the quiz's order (the
// positions never answered first, then the missed ones, then the oldest answers).

export const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

// A board FEN as 8 rows (rank 8 first) of 8 squares: a piece letter or "".
function grid(fen) {
  return fen.split(" ")[0].split("/").map((row) => {
    const out = [];
    for (const c of row) {
      if (c >= "1" && c <= "8") for (let i = 0; i < Number(c); i++) out.push("");
      else out.push(c);
    }
    return out;
  });
}

function boardFen(rows) {
  return rows.map((row) => {
    let s = "", gap = 0;
    for (const c of row) {
      if (!c) gap += 1;
      else { s += (gap || "") + c; gap = 0; }
    }
    return s + (gap || "");
  }).join("/");
}

const at = (square) => [8 - Number(square[1]), square.charCodeAt(0) - 97];  // [row, column]

// The board FEN after a legal move in UCI ("e2e4", "e7e8q", "e1g1"): castling moves the rook too, en passant takes the
// pawn beside, a promotion keeps the mover's color.
export function applyUci(fen, uci) {
  const rows = grid(fen);
  const [fr, fc] = at(uci.slice(0, 2)), [tr, tc] = at(uci.slice(2, 4));
  const piece = rows[fr][fc];
  if (!piece) return boardFen(rows);
  const white = piece === piece.toUpperCase();
  if (piece.toLowerCase() === "k" && Math.abs(tc - fc) === 2) {  // castling: the rook jumps over the king
    const [from, to] = tc > fc ? [7, 5] : [0, 3];
    rows[fr][to] = rows[fr][from];
    rows[fr][from] = "";
  }
  if (piece.toLowerCase() === "p" && fc !== tc && !rows[tr][tc]) rows[fr][tc] = "";  // en passant
  rows[fr][fc] = "";
  rows[tr][tc] = uci[4] ? (white ? uci[4].toUpperCase() : uci[4].toLowerCase()) : piece;
  return boardFen(rows);
}

// Every position of a game, from the start: [start, after the first move, ...].
export function positions(moves, start = START) {
  const out = [start];
  for (const uci of moves) out.push(applyUci(out[out.length - 1], uci));
  return out;
}

// A structure's picture (its pawns) with a piece put on a square: a route's piece where the route starts.
export function withPiece(fen, square, letter) {
  const rows = grid(fen);
  const [r, c] = at(square);
  rows[r][c] = letter;
  return boardFen(rows);
}

// The arrows of a plan from one of its steps: a route's moves from that step on (the later ones dashed), a break's move.
export function planArrows(plan, step = 0, kind = "") {
  return plan.moves.slice(step).map(([from, to], i) => ({ from, to, kind, dashed: i > 0 }));
}

// The quiz's verdict on a move (null = "show the answer"): {right, cand}, cand = [uci, san, plan, step, cost, ok] when the
// move is one of the plan moves legal there.
export function judge(item, uci) {
  const cand = uci ? item.cands.find((c) => c[0] === uci) || null : null;
  return { right: Boolean(uci && item.right.includes(uci)), cand };
}

// The quiz's positions in the order to ask them. `ao` = the puzzle progress's answers ([time, id, right], After the
// opening's and these): never answered first (in the page's order), then the ones whose last answer was wrong, then
// the ones answered right; the oldest answer first inside each.
export function quizOrder(items, ao) {
  const last = {};
  for (const [time, id, right] of ao || []) if (!last[id] || last[id][0] <= time) last[id] = [time, right];
  const rank = (item) => (last[item.id] ? (last[item.id][1] ? 2 : 1) : 0);
  const when = (item) => (last[item.id] ? last[item.id][0] : 0);
  return items.map((item, i) => [item, i])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || when(a[0]) - when(b[0]) || a[1] - b[1])
    .map(([item]) => item);
}
