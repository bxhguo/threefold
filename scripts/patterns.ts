// Prints the patterns in a Threefold backup, and optionally every mistake with its type.
// node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/patterns.ts <backup.json> <usernames> [mistakes]
import { readFileSync } from "node:fs";
import type { GameReview } from "../src/analysis/analyze.ts";
import { DEPTH } from "../src/analysis/constants.ts";
import { loadGame } from "../src/analysis/loadGame.ts";
import { findSide, KINDS } from "../src/analysis/pgnFile.ts";
import { sanLine } from "../src/analysis/reasons.ts";
import type { SavedGame } from "../src/library/saved.ts";
import { type GameFacts, gameFacts, moveNumberOf } from "../src/patterns/facts.ts";
import { enough, type Finding, findPatterns, type Group } from "../src/patterns/patterns.ts";

const [file, names, detail] = process.argv.slice(2);
if (!file || !names) throw new Error("Usage: patterns.ts <backup.json> <usernames, with commas> [mistakes]");
const { games, reviews } = JSON.parse(readFileSync(file, "utf8")) as { games: SavedGame[]; reviews: { id: string; review: GameReview }[] };
const quick = new Map(reviews.filter(({ review }) => review.depth === DEPTH.quick).map(({ id, review }) => [id, review]));

const start = performance.now();
const facts: (GameFacts & { kind: string })[] = [];
const line = (fen: string, pv: string[], count: number) => sanLine(fen, pv, count).join(" ");
const mistakes: string[] = [];
for (const { id, pgn, kind, endedAt, side: picked } of games) {
  const review = quick.get(id);
  const loaded = loadGame(pgn);
  if (!review || "error" in loaded) continue;
  const side = findSide(loaded.game.headers, names.split(",")) ?? picked;
  if (!side) continue;
  const found = gameFacts(id, loaded.game, review, side);
  facts.push({ ...found, kind });
  for (const { ply, mistake, loss, winBefore } of found.moves) {
    if (!mistake) continue;
    const move = loaded.game.moves[ply]!;
    const { best, played, grade } = review.moves[ply]!;
    mistakes.push([
      `${mistake.toUpperCase()} (${grade}) ${kind} ${new Date(endedAt * 1000).toISOString().slice(0, 10)} move ${moveNumberOf(ply, loaded.game.first)}${side === "w" ? "." : "..."}${move.san}, ${winBefore.toFixed(0)}% to ${(winBefore - loss).toFixed(0)}%`,
      `  ${move.before}`,
      `  best ${best.mate ? `mate ${best.mate}: ` : ""}${line(move.before, best.pv, 7)}`,
      `  mine ${played.mate ? `mate ${played.mate}: ` : ""}${line(move.before, played.pv, 8)}`,
    ].join("\n"));
  }
}
console.log(`${facts.length} games read in ${Math.round(performance.now() - start)} ms`);

const show = (name: string, { games, moves, average, cost, clear }: Group) =>
  console.log(`  ${name.padEnd(34)} ${String(games).padStart(3)} games ${String(moves.length).padStart(5)} moves  loses ${average.toFixed(2).padStart(5)} a move  costs ${cost.toFixed(1).padStart(6)} a game${clear ? "" : " (could be chance)"}`);
const nameOf = (finding: Finding) =>
  finding.kind === "phase" ? finding.phase : finding.kind === "clock" ? finding.clock : `${finding.group.family} (${finding.group.side})`;
for (const kind of KINDS) {
  const played = facts.filter((game) => game.kind === kind);
  if (!played.length) continue;
  const p = findPatterns(played);
  console.log(`\n${kind.toUpperCase()}: ${p.games} games`);
  show("overall", p.overall);
  for (const { phase, group } of p.phases) show(phase, group);
  for (const { clock, group } of p.clocks) show(clock, group);
  for (const group of p.openings.filter(enough)) {
    show(`${group.family} (${group.side})`, group);
    console.log(`    ${JSON.stringify(group.results)} win chance at move 12: ${group.winAtMove12?.toFixed(1)} in ${group.gamesAtMove12} games`);
  }
  console.log(`  openings with fewer games: ${p.openings.filter((group) => !enough(group)).length}`);
  console.log(`  leaks: ${p.leaks.map(nameOf).join(", ")}; strengths: ${p.strengths.map(nameOf).join(", ")}`);
  console.log(`  winning in ${p.winning.games} games, not won ${p.winning.slips.length}`);
  for (const { group, moves, games, types } of p.mistakes) {
    console.log(`  ${group.toUpperCase().padEnd(18)} ${moves.length} in ${games} games`);
    for (const { type, moves, games } of types) console.log(`    ${type.padEnd(16)} ${moves.length} in ${games} games`);
  }
}
if (detail) console.log(`\n${mistakes.join("\n\n")}`);
