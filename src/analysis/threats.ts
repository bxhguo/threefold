import { Chess, type Color, type Move, type Square } from "chess.js";
import { exchangeGain, pieceValue, promotionGain } from "./captureCheck.ts";

export const other = (color: Color): Color => (color === "w" ? "b" : "w");

/** The same position with the other side to move, which shows what that side is threatening. */
export function pass(fen: string): Chess {
  const [board, turn, castling, , ...counters] = fen.split(" ");
  return new Chess([board, other(turn as Color), castling, "-", ...counters].join(" "));
}

export const toMove = (text: string) => ({ from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] });

/** The other side's pieces that the side to move can win material by taking, with how much each is worth to them. */
export function winnable(chess: Chess): Map<Square, number> {
  const found = new Map<Square, number>();
  for (const piece of chess.board().flat()) {
    if (!piece || piece.color === chess.turn() || piece.type === "k") continue;
    const gain = exchangeGain(chess, piece.square);
    if (gain > 0) found.set(piece.square, gain);
  }
  return found;
}

/** A checkmate the side to move has, in the usual notation. */
export const mateInOne = (chess: Chess): string | undefined => chess.moves().find((san) => san.endsWith("#"));

export interface Swing {
  /** Pawns' worth of material `side` is up, compared with the start. */
  gain: number;
  /** What each side took. */
  won: Move[];
  lost: Move[];
}

/**
 * What the first `count` half-moves of a line win for `side`. The half-move after that is looked at too,
 * so taking something that is taken straight back isn't a gain.
 */
export function swing(fen: string, line: string[], count: number, side: Color): Swing {
  const chess = new Chess(fen);
  const now: Swing = { gain: 0, won: [], lost: [] };
  for (const [i, text] of line.slice(0, count + 1).entries()) {
    const move = chess.move(toMove(text));
    const value = pieceValue(move.captured) + promotionGain(move);
    if (!value || (i === count && move.color === side)) continue;
    now.gain += move.color === side ? value : -value;
    (move.color === side ? now.won : now.lost).push(move);
  }
  return now;
}
