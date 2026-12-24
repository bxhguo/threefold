// Reviews PGN files from the command line: node scripts/review.ts <depth> <file.pgn>...
// With no files it reviews the famous games from the spec. Files run at the same time.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { analyzeGame } from "../src/analysis/analyze.ts";
import { parseGame } from "../src/analysis/game.ts";
import { GAMES } from "../tests/helpers/games.ts";
import { startNodeEngine } from "../tests/helpers/nodeEngine.ts";

const [depth = "14", ...files] = process.argv.slice(2);
const { repetition: _, ...famous } = GAMES;
const games = files.length ? files.map((f) => [basename(f), readFileSync(f, "utf8")] as const) : Object.entries(famous);

const reports = await Promise.all(
  games.map(async ([name, pgn]) => {
    const engine = await startNodeEngine();
    const started = performance.now();
    const review = await analyzeGame(parseGame(pgn), engine, { depth: Number(depth), checkGreat: true });
    engine.close();
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const { white, black } = review.accuracy;
    const rows = review.moves
      .filter((m) => (m.label && m.label !== "book") || m.loss >= 5)
      .map((m) => {
        const number = `${Math.floor(m.ply / 2) + 1}${m.color === "w" ? "." : "..."}${m.san}`;
        return `  ${number.padEnd(12)}${m.grade.padEnd(11)}${(m.label ?? "").padEnd(10)}loss ${m.loss.toFixed(1).padStart(5)}  win ${m.winBefore.toFixed(0).padStart(2)} -> ${m.winAfter.toFixed(0).padStart(2)}  best ${m.best.pv[0]}`;
      });
    return [
      `${name}: depth ${depth}, ${review.moves.length} half-moves, ${seconds} s`,
      `  accuracy ${white?.toFixed(1)} / ${black?.toFixed(1)}, ${review.opening.name}, book ${review.opening.plies}`,
      ...rows,
    ].join("\n");
  }),
);
console.log(reports.join("\n\n"));
