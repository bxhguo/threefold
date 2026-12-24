import { ACCURACY as A } from "./constants.ts";
import { clamp } from "./winChance.ts";

export function moveAccuracy(loss: number): number {
  return clamp(A.scale * Math.exp(-A.decay * loss) + A.offset + A.bonus, 0, 100);
}

function standardDeviation(values: number[]): number {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
}

/** One weight per half-move, from how much the win chance was swinging around it. */
function moveWeights(whiteWin: number[]): number[] {
  const plies = whiteWin.length - 1;
  const size = clamp(Math.floor(plies / A.pliesPerWindowStep), A.minWindow, A.maxWindow);
  const windows: number[][] = [];
  for (let start = 0; start + size <= whiteWin.length; start++) windows.push(whiteWin.slice(start, start + size));
  const padding = Array.from({ length: size - 2 }, () => windows[0]!);
  return [...padding, ...windows].map((w) => clamp(standardDeviation(w), A.minWeight, A.maxWeight));
}

/**
 * Game accuracy for both players.
 * @param whiteWin White's win chance in every position, start to final (one more than the moves)
 * @param losses win chance lost by each move
 * @param first who made the first move
 */
export function gameAccuracy(whiteWin: number[], losses: number[], first: "w" | "b" = "w") {
  if (whiteWin.length !== losses.length + 1) throw new Error("Need one more position than moves");
  const weights = losses.length ? moveWeights(whiteWin) : [];
  const score = (parity: number): number | null => {
    const moves = losses
      .map((loss, ply) => ({ accuracy: moveAccuracy(loss), weight: weights[ply]!, ply }))
      .filter((m) => m.ply % 2 === parity);
    if (!moves.length) return null;
    const totalWeight = moves.reduce((sum, m) => sum + m.weight, 0);
    const weighted = moves.reduce((sum, m) => sum + m.accuracy * m.weight, 0) / totalWeight;
    const harmonic = moves.length / moves.reduce((sum, m) => sum + 1 / Math.max(A.harmonicFloor, m.accuracy), 0);
    return (weighted + harmonic) / 2;
  };
  return first === "w" ? { white: score(0), black: score(1) } : { white: score(1), black: score(0) };
}
