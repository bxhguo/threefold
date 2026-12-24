import positions from "./book.json" with { type: "json" };

const book = positions as Record<string, string | 0>;

/** The position without its move counters. */
export const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

export interface Opening {
  /** Half-moves from the start whose positions are all in the openings set. */
  plies: number;
  /** The last named position reached inside those half-moves. */
  name: string | null;
  /** The part of the name before the colon. */
  family: string | null;
}

/** @param fens the position after each half-move */
export function findOpening(fens: string[]): Opening {
  let plies = 0;
  let name: string | null = null;
  for (const fen of fens) {
    const entry = book[positionKey(fen)];
    if (entry === undefined) break;
    plies++;
    if (entry) name = entry;
  }
  return { plies, name, family: name && name.split(":")[0]! };
}
