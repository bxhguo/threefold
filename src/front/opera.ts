import type { GameReview } from "../analysis/analyze.ts";
import { parseGame } from "../analysis/game.ts";
import { OPERA } from "./famous.ts";
import sample from "./sample.json" with { type: "json" };

/** The Opera Game, already reviewed. */
export const opera = { game: parseGame(OPERA), pgn: OPERA, review: sample.opera as unknown as GameReview };
