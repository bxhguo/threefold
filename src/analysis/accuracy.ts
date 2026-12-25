import { ACCURACY_DECAY, ACCURACY_RATING } from "./constants.ts";

/**
 * Game accuracy for both players, from the average win chance each of their moves lost.
 * Every move counts, including Book and Forced ones. A player with no moves gets null.
 * @param losses win chance lost by each move, in the order played
 * @param first who made the first move
 */
export function gameAccuracy(losses: number[], first: "w" | "b" = "w") {
  const score = (parity: number): number | null => {
    const own = losses.filter((_, ply) => ply % 2 === parity);
    if (!own.length) return null;
    return 100 * Math.exp((-ACCURACY_DECAY * own.reduce((sum, loss) => sum + loss, 0)) / own.length);
  };
  return first === "w" ? { white: score(0), black: score(1) } : { white: score(1), black: score(0) };
}

/**
 * A score as chess.com would give it to a player with this rating. Saved scores are the ones without a rating,
 * so changing the adjustment doesn't mean reviewing anything again.
 */
export function adjustForRating(score: number, rating: string | number | undefined): number {
  const { usual, power, min, max } = ACCURACY_RATING;
  const elo = Number(rating);
  if (!elo) return score;
  return 100 * (score / 100) ** ((Math.min(max, Math.max(min, elo)) / usual) ** power);
}
