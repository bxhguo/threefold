import type { Chess, Color, Move, PieceSymbol, Square } from "chess.js";
import { PIECE_VALUES } from "./constants.ts";

export const pieceValue = (piece: PieceSymbol | undefined) =>
  piece === undefined || piece === "k" ? 0 : PIECE_VALUES[piece];

export const promotionGain = ({ promotion }: Pick<Move, "promotion">) => (promotion ? pieceValue(promotion) - pieceValue("p") : 0);

const attackerCost = (move: Move) => (move.piece === "k" ? Infinity : pieceValue(move.piece));

/**
 * The most material the side to move can win by capturing on one square, cheapest
 * attacker first, with each side stopping when carrying on would lose material.
 * Only legal captures count, so pinned pieces can't take part.
 */
export function exchangeGain(chess: Chess, square: Square): number {
  const target = chess.get(square);
  if (!target) return 0;
  // Asking for the attackers' moves alone is much faster than listing every legal move.
  const captures = chess
    .attackers(square, chess.turn())
    .flatMap((from) => chess.moves({ square: from, verbose: true }))
    .filter((m) => m.to === square && m.captured && (!m.promotion || m.promotion === "q"));
  if (!captures.length) return 0;
  const capture = captures.reduce((a, b) => (attackerCost(b) < attackerCost(a) ? b : a));
  chess.move({ from: capture.from, to: capture.to, promotion: capture.promotion });
  const reply = exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, pieceValue(target.type) + promotionGain(capture) - reply);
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
