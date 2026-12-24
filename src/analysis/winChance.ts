import { CP_LIMIT, WIN_CHANCE_SLOPE } from "./constants.ts";

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Win chance from 0 to 100 for the side the score belongs to. */
export function winChance(cp: number): number {
  return 100 / (1 + Math.exp(-WIN_CHANCE_SLOPE * clamp(cp, -CP_LIMIT, CP_LIMIT)));
}
