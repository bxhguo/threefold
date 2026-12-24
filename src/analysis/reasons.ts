import { Chess, type Move, type PieceSymbol, type Square } from "chess.js";
import type { Line } from "../engine/engine.ts";
import { exchangeGain, pieceValue } from "./captureCheck.ts";
import { REASONS } from "./constants.ts";

const NAMES: Record<PieceSymbol, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** Turns the engine's UCI moves into the usual notation. */
export function sanLine(fen: string, pv: string[], count: number): string[] {
  const chess = new Chess(fen);
  return pv.slice(0, count).map((m) => chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san);
}

export interface Judged {
  loss: number;
  best: Line;
  played: Line;
}

const isMateFor = (line: Line) => line.mate !== null && line.mate > 0;

/** The better move was a forced mate, and the move played gave it up. */
const missedMate = (r: Judged) =>
  isMateFor(r.best) && !isMateFor(r.played) && (r.loss >= REASONS.minLoss || r.best.mate! <= REASONS.shortMate);

export const deservesBetterMove = (r: Judged) => r.loss >= REASONS.minLoss || missedMate(r);

/**
 * One sentence on why a move was wrong, or null when no simple rule fits. The page then
 * shows the engine's line, because a guess would be worse than nothing.
 * @param whose "your", "their" or "the", for the mover's pieces
 */
export function reasonFor(move: Move, review: Judged, whose: string): string | null {
  if (!deservesBetterMove(review)) return null;
  const { best, played } = review;
  const bestSan = sanLine(move.before, best.pv, 1)[0]!;

  if (missedMate(review)) {
    return best.mate === 1 ? `Missed ${bestSan.replace("#", "")}, which is checkmate.` : `Missed ${bestSan}, which forces mate in ${best.mate}.`;
  }
  if (played.mate !== null && played.mate < 0 && !(best.mate !== null && best.mate < 0)) {
    const reply = sanLine(move.before, played.pv, 2)[1];
    return reply?.endsWith("#") ? `Allows ${reply.slice(0, -1)}, which is checkmate.` : `Allows a forced mate in ${-played.mate}.`;
  }

  // A piece left to be taken, but only when the engine's own reply takes it.
  const after = new Chess(move.after);
  const target = played.pv[1]?.slice(2, 4) as Square | undefined;
  const hanging = target && after.get(target);
  if (hanging && hanging.color === move.color && hanging.type !== "p") {
    if (exchangeGain(after, target) - pieceValue(move.captured) >= REASONS.minMaterial) {
      return `Leaves ${whose} ${NAMES[hanging.type]} on ${target} to be taken.`;
    }
  }

  // A better capture, unless the move played took the same piece another way.
  const before = new Chess(move.before);
  const square = best.pv[0]!.slice(2, 4) as Square;
  const prize = before.get(square);
  if (prize && prize.color !== move.color && move.to !== square) {
    const gain = exchangeGain(before, square);
    if (gain >= REASONS.minMaterial) {
      return `Missed ${bestSan}, which wins ${gain === pieceValue(prize.type) ? `a ${NAMES[prize.type]}` : "material"}.`;
    }
  }
  return null;
}
