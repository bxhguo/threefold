// Lists our accuracy beside chess.com's: node scripts/compareAccuracy.ts <games.json> <reviews.json> <my usernames, comma separated>
import { readFileSync } from "node:fs";
import { adjustForRating, gameAccuracy } from "../src/analysis/accuracy.ts";
import type { GameReview } from "../src/analysis/analyze.ts";
import { type ApiGame, splitSample } from "./reviewForComparison.ts";

const [gamesFile, reviewsFile, names = ""] = process.argv.slice(2);
const games = JSON.parse(readFileSync(gamesFile!, "utf8")) as ApiGame[];
const reviews = JSON.parse(readFileSync(reviewsFile!, "utf8")) as Record<string, GameReview>;
const mine = names.toLowerCase().split(",");

interface Score { ours: number; theirs: number; me: boolean }

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** How alike two orders are: 1 is the same order, 0 is no link. Ties share a rank. */
function rankCorrelation(scores: Score[]): number {
  const ranks = (values: number[]) => values.map((v) => values.filter((w) => w < v).length + (values.filter((w) => w === v).length - 1) / 2);
  const [a, b] = [ranks(scores.map((s) => s.ours)), ranks(scores.map((s) => s.theirs))];
  const [ma, mb] = [mean(a), mean(b)];
  const top = a.reduce((sum, v, i) => sum + (v - ma) * (b[i]! - mb), 0);
  return top / Math.sqrt(a.reduce((s, v) => s + (v - ma) ** 2, 0) * b.reduce((s, v) => s + (v - mb) ** 2, 0));
}

function report(title: string, list: ApiGame[]) {
  const done = list.filter((g) => reviews[g.uuid]);
  if (!done.length) return;
  console.log(`\n${title}: ${done.length} of ${list.length} games\n`);
  console.log("date        type    moves   mine: ours  theirs   diff   them: ours  theirs   diff   same winner?");
  const scores: Score[] = [];
  let agree = 0;
  for (const game of done) {
    const { moves } = reviews[game.uuid]!;
    // Worked out again from the saved losses, so a change to the score shows without new searches.
    const accuracy = gameAccuracy(moves.map((m) => m.loss), moves[0]!.color);
    const me = mine.includes(game.white.username.toLowerCase()) ? "white" : "black";
    const them = me === "white" ? "black" : "white";
    const pair = [me, them].map((side, i) => ({ ours: adjustForRating(accuracy[side as "white"]!, game[side as "white"].rating), theirs: game.accuracies[side as "white"], me: i === 0 }));
    scores.push(...pair);
    const same = Math.sign(pair[0]!.ours - pair[1]!.ours) === Math.sign(pair[0]!.theirs - pair[1]!.theirs);
    if (same) agree++;
    const cells = pair.map((s) => `${s.ours.toFixed(1).padStart(10)}${s.theirs.toFixed(1).padStart(8)}${(s.ours - s.theirs).toFixed(1).padStart(7)}`);
    console.log(`${new Date(game.end_time * 1000).toISOString().slice(0, 10)}  ${game.time_class.padEnd(7)}${String(Math.ceil(moves.length / 2)).padStart(4)}  ${cells.join("  ")}   ${same ? "yes" : "NO"}`);
  }
  const lean = scores.map((s) => s.ours - s.theirs);
  const spread = Math.sqrt(mean(lean.map((d) => (d - mean(lean)) ** 2)));
  console.log(`\n${scores.length} scores: average difference ${mean(lean).toFixed(1)}, spread ${spread.toFixed(1)}, average size ${mean(lean.map(Math.abs)).toFixed(1)}`);
  console.log(`we are higher in ${lean.filter((d) => d > 0).length} of ${lean.length}; same player ahead in ${agree} of ${done.length}`);
  console.log(`order agreement: all ${rankCorrelation(scores).toFixed(2)}, mine only ${rankCorrelation(scores.filter((s) => s.me)).toFixed(2)}`);
  const labels: Record<string, number> = {};
  let total = 0;
  for (const game of done) for (const move of reviews[game.uuid]!.moves) {
    total++;
    const name = move.label ?? move.grade;
    labels[name] = (labels[name] ?? 0) + 1;
  }
  console.log(`${total} moves: ${Object.entries(labels).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}`).join(", ")}`);
}

const { sample, rest } = splitSample(games);
report("SAMPLE (newest 6 blitz and 4 rapid)", sample);
report("THE OTHERS", rest);
