// Finds the puzzles in a Threefold backup, and checks that the move played in the game is never a right answer.
// node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/puzzles.ts <backup.json> <usernames, with commas> [results.json]
import { readFileSync, writeFileSync } from "node:fs";
import { type GameReview, isError } from "../src/analysis/analyze.ts";
import { DEPTH, PRACTICE } from "../src/analysis/constants.ts";
import { uci } from "../src/analysis/game.ts";
import { loadGame } from "../src/analysis/loadGame.ts";
import { findSide } from "../src/analysis/pgnFile.ts";
import type { SavedGame } from "../src/library/saved.ts";
import { findPuzzles, judge } from "../src/practice/puzzles.ts";
import { startNodeEngine } from "../tests/helpers/nodeEngine.ts";

const [file, names, out] = process.argv.slice(2);
if (!file || !names) throw new Error("Usage: puzzles.ts <backup.json> <usernames, with commas> [results.json]");
const { games, reviews } = JSON.parse(readFileSync(file, "utf8")) as { games: SavedGame[]; reviews: { id: string; review: GameReview }[] };
const quick = new Map(reviews.filter(({ review }) => review.depth === DEPTH.quick).map(({ id, review }) => [id, review]));
const waiting = [...games];
const results: { id: string; kind: string; mistakes: number; found: { ply: number; best: string; playedLoss: number }[] }[] = [];
const start = performance.now();

await Promise.all(
  Array.from({ length: 3 }, async () => {
    const engine = await startNodeEngine();
    for (let saved = waiting.shift(); saved; saved = waiting.shift()) {
      const loaded = loadGame(saved.pgn);
      const review = quick.get(saved.id);
      if ("error" in loaded || !review) continue;
      const { game } = loaded;
      const side = findSide(game.headers, names.split(",")) ?? saved.side;
      if (!side) continue;
      const check = await findPuzzles(game, review, side, engine);
      const found = [];
      for (const puzzle of check.found) {
        const move = game.moves[puzzle.ply]!;
        const played = await judge(game, puzzle, uci(move), engine);
        found.push({ ply: puzzle.ply, best: puzzle.best.pv[0]!, playedLoss: played.loss });
      }
      results.push({ id: saved.id, kind: saved.kind, mistakes: review.moves.filter((m) => m.color === side && isError(m)).length, found });
    }
    engine.close();
  }),
);
const seconds = (performance.now() - start) / 1000;
for (const kind of new Set(results.map((r) => r.kind))) {
  const list = results.filter((r) => r.kind === kind);
  const all = list.flatMap((r) => r.found);
  console.log(`${kind}: ${all.length} puzzles from ${list.reduce((n, r) => n + r.mistakes, 0)} mistakes in ${list.length} games; the move played would pass in ${all.filter((p) => p.playedLoss < PRACTICE.maxLoss).length}`);
}
console.log(`${seconds.toFixed(0)} s with 3 engines`);
if (out) writeFileSync(out, JSON.stringify(results));
