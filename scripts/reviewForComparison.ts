// Reviews chess.com games that carry chess.com's own accuracies, for step 4.
//   node scripts/reviewForComparison.ts <games.json> <reviews.json> [depth] [engines at once]
// games.json is a list of games from the chess.com API. Finished reviews are saved as they come in,
// so a stopped run carries on where it left off. Both files hold personal games: keep them in private/.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { analyzeGame, type GameReview } from "../src/analysis/analyze.ts";
import { parseGame } from "../src/analysis/game.ts";
import { startNodeEngine } from "../tests/helpers/nodeEngine.ts";

export interface ApiGame {
  uuid: string;
  pgn: string;
  end_time: number;
  time_class: string;
  accuracies: { white: number; black: number };
  white: { username: string; rating: number };
  black: { username: string; rating: number };
}

/** The games to compare first, chosen by this rule and not by their results. */
const SAMPLE: Record<string, number> = { blitz: 6, rapid: 4 };

export function splitSample(games: ApiGame[]): { sample: ApiGame[]; rest: ApiGame[] } {
  const newest = [...games].sort((a, b) => b.end_time - a.end_time);
  const taken: Record<string, number> = {};
  const sample = newest.filter((g) => (taken[g.time_class] = (taken[g.time_class] ?? 0) + 1) <= (SAMPLE[g.time_class] ?? 0));
  return { sample, rest: newest.filter((g) => !sample.includes(g)) };
}

if (import.meta.filename === process.argv[1]) {
  const [gamesFile, reviewsFile, depth = "18", engines = "4"] = process.argv.slice(2);
  if (!gamesFile || !reviewsFile) throw new Error("Usage: reviewForComparison.ts <games.json> <reviews.json> [depth] [engines]");
  const { sample, rest } = splitSample(JSON.parse(readFileSync(gamesFile, "utf8")) as ApiGame[]);
  const reviews: Record<string, GameReview> = existsSync(reviewsFile) ? JSON.parse(readFileSync(reviewsFile, "utf8")) : {};
  const waiting = [...sample, ...rest].filter((g) => !reviews[g.uuid]);
  const started = performance.now();

  await Promise.all(
    Array.from({ length: Number(engines) }, async () => {
      const engine = await startNodeEngine();
      for (let game = waiting.shift(); game; game = waiting.shift()) {
        reviews[game.uuid] = await analyzeGame(parseGame(game.pgn), engine, { depth: Number(depth), checkGreat: true });
        writeFileSync(reviewsFile, JSON.stringify(reviews), { mode: 0o600 });
        const minutes = ((performance.now() - started) / 60000).toFixed(1);
        console.log(`${minutes} min: ${Object.keys(reviews).length} done, ${sample.filter((g) => reviews[g.uuid]).length} of ${sample.length} in the sample`);
      }
      engine.close();
    }),
  );
}
