import type { Chess, Color, Move, PieceSymbol, Square } from "chess.js";
import { PIECE_VALUES } from "./constants.ts";

export const pieceValue = (piece: PieceSymbol | undefined) =>
  piece === undefined || piece === "k" ? 0 : PIECE_VALUES[piece];

export const promotionGain = ({ promotion }: Pick<Move, "promotion">) => (promotion ? pieceValue(promotion) - pieceValue("p") : 0);

const attackerCost = (chess: Chess, from: Square) => {
  const { type } = chess.get(from)!;
  return type === "k" ? Infinity : pieceValue(type);
};

/** Plays the cheapest legal capture on a square, or returns null when there isn't one. */
function capture(chess: Chess, to: Square): Move | null {
  const attackers = chess.attackers(to, chess.turn()).map((from) => ({ from, cost: attackerCost(chess, from) }));
  for (const { from } of attackers.sort((a, b) => a.cost - b.cost)) {
    try {
      // The promotion only counts when a pawn gets there. Trying is much faster than listing every legal move.
      return chess.move({ from, to, promotion: "q" });
    } catch {
      // A pinned piece, or a king that would step into check.
    }
  }
  return null;
}

/**
 * The most material the side to move can win by capturing on one square, cheapest
 * attacker first, with each side stopping when carrying on would lose material.
 * Only legal captures count, so pinned pieces can't take part.
 */
export function exchangeGain(chess: Chess, square: Square): number {
  const target = chess.get(square);
  if (!target) return 0;
  const taken = capture(chess, square);
  if (!taken) return 0;
  const reply = exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, pieceValue(target.type) + promotionGain(taken) - reply);
}

/**
 * What a move leaves for the opponent to take: their biggest gain on any of the mover's
 * knights, bishops, rooks and queens, minus what the move itself won by capturing or promoting.
 * @param chess the position after the move, with the opponent to play
 */
export function captureCheck(chess: Chess, move: Pick<Move, "captured" | "promotion">): number {
  const mover: Color = chess.turn() === "w" ? "b" : "w";
  let biggest = 0;
  for (const piece of chess.board().flat()) {
    if (!piece || piece.color !== mover || piece.type === "p" || piece.type === "k") continue;
    biggest = Math.max(biggest, exchangeGain(chess, piece.square));
  }
  return biggest - pieceValue(move.captured) - promotionGain(move);
}
