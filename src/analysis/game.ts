import { Chess, type Color, type Move } from "chess.js";

export interface Game {
  headers: Record<string, string>;
  /** Only set when the game didn't begin from the normal starting position. */
  startFen?: string;
  first: Color;
  moves: Move[];
  /** Seconds the mover had left after each move, where the PGN says. */
  clocks: (number | null)[];
}

export const uci = (move: Move) => move.from + move.to + (move.promotion ?? "");

function readClock(comment: string | undefined): number | null {
  const clock = comment?.match(/%clk (\d+):(\d+):([\d.]+)/);
  return clock ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : null;
}

/** Reads one game. Throws if the PGN is invalid. */
export function parseGame(pgn: string): Game {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const headers = chess.getHeaders();
  const moves = chess.history({ verbose: true });
  const startFen = headers.SetUp === "1" ? headers.FEN : undefined;
  const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]));
  const clocks = moves.map((move) => readClock(comments.get(move.after)));
  return { headers, startFen, first: moves[0]?.color ?? "w", moves, clocks };
}

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/**
 * 64-bit text hash (cyrb53's mixing, both halves kept). Not crypto.subtle, which browsers
 * turn off on plain http, and that is how a phone opens the dev server.
 */
function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [b, a].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}

/**
 * The key a game is stored under. Chess.com's API gives a `uuid` that also ends the PGN's
 * `Link` header, so an imported game and a pasted copy get the same key. The API's `url`
 * is a different address and must not be used. Other PGNs get a hash of players, date and moves.
 */
export function gameKey(game: Game): string {
  const uuid = game.headers.Link?.match(UUID)?.[0];
  if (uuid) return uuid.toLowerCase();
  const { White, Black, UTCDate, Date: date, UTCTime } = game.headers;
  return `hash-${hash([White, Black, UTCDate ?? date, UTCTime, ...game.moves.map(uci)].join("|").toLowerCase())}`;
}
