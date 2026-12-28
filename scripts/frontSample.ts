// Makes the sample the front page shows, src/front/sample.json. Name the parts to redo, or none for both; "patterns" takes about five minutes.
// node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/frontSample.ts [famous] [patterns]
// The review and the puzzle come from two famous games. The patterns come from games a weakened Stockfish plays against itself, so nobody's own games are in it.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Chess } from "chess.js";
import { analyzeGame } from "../src/analysis/analyze.ts";
import { DEPTH, ENGINE } from "../src/analysis/constants.ts";
import { parseGame } from "../src/analysis/game.ts";
import { type GameFacts, gameFacts } from "../src/patterns/facts.ts";
import { findPatterns, type Group } from "../src/patterns/patterns.ts";
import { findPuzzles } from "../src/practice/puzzles.ts";
import { IMMORTAL, OPERA } from "../src/front/famous.ts";
import { trimReview } from "../src/library/saved.ts";
import { startNodeEngine } from "../tests/helpers/nodeEngine.ts";

const ENGINES = 5;
const GAMES_EACH = 12;
/** What the player opens with, and as which side. */
const OPENINGS: [side: "w" | "b", moves: string][] = [
  ["w", "e4 e5 Nf3 Nc6 Bc4"],
  ["w", "e4 c5 Nf3 d6 d4"],
  ["w", "d4 d5 c4 e6 Nc3"],
  ["b", "e4 c6 d4 d5"],
  ["b", "d4 Nf6 c4 g6 Nc3 Bg7"],
];
const LEVEL = { skill: 3, depth: 5 };
const LONGEST = 160;

/** The engine with its Skill Level turned down, which makes it pick worse moves on purpose. */
function startPlayer() {
  const child = spawn(process.execPath, [join(import.meta.dirname, "../public", ENGINE.file)]);
  let onMove = (_: string) => {};
  createInterface({ input: child.stdout }).on("line", (line) => line.startsWith("bestmove") && onMove(line.split(" ")[1]!));
  child.stdin.write(`uci\nsetoption name Skill Level value ${LEVEL.skill}\n`);
  return {
    move: (moves: string[]) =>
      new Promise<string>((resolve) => {
        onMove = resolve;
        child.stdin.write(`position startpos moves ${moves.join(" ")}\ngo depth ${LEVEL.depth}\n`);
      }),
    close: () => child.kill(),
  };
}

async function makePatterns() {
  const jobs = Array.from({ length: GAMES_EACH }, () => OPENINGS).flat();
  const total = jobs.length;
  const facts: GameFacts[] = [];
  await Promise.all(Array.from({ length: ENGINES }, async () => {
    const [player, engine] = [startPlayer(), await startNodeEngine()];
    for (let job = jobs.pop(); job; job = jobs.pop()) {
      const [side, opening] = job;
      const chess = new Chess();
      for (const san of opening.split(" ")) chess.move(san);
      while (!chess.isGameOver() && chess.history().length < LONGEST) {
        const move = await player.move(chess.history({ verbose: true }).map((m) => m.lan));
        chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
      }
      chess.setHeader("Result", chess.isCheckmate() ? (chess.turn() === "w" ? "0-1" : "1-0") : "1/2-1/2");
      const game = parseGame(chess.pgn());
      const review = await analyzeGame(game, engine, { depth: DEPTH.quick });
      facts.push(gameFacts(`sample ${facts.length + 1}`, game, review, side));
      console.log(`${facts.length} of ${total}`);
    }
    player.close();
    engine.close();
  }));
  const { overall, phases, openings, leaks, strengths, winning, mistakes, games } = findPatterns(facts);
  /** Everything the page shows, without the moves themselves. */
  const size = <T extends Group>({ moves, ...rest }: T) => ({ ...rest, moves: moves.length });
  return {
    games,
    overall: size(overall),
    phases: phases.map(({ phase, group }) => ({ phase, group: size(group) })),
    openings: openings.map(size),
    leaks: leaks.map((finding) => ({ ...finding, group: size(finding.group) })),
    strengths: strengths.map((finding) => ({ ...finding, group: size(finding.group) })),
    winning: { ...winning, slips: winning.slips.length },
    mistakes: mistakes.map(({ moves, types, ...rest }) => ({
      ...rest,
      moves: moves.length,
      types: types.map(({ moves, ...type }) => ({ ...type, moves: moves.length })),
    })),
  };
}

async function makeFamous() {
  const [opera, immortal] = await Promise.all([OPERA, IMMORTAL].map(async (pgn) => {
    const engine = await startNodeEngine();
    const game = parseGame(pgn);
    const review = await analyzeGame(game, engine, { depth: DEPTH.full, checkGreat: true });
    const { found } = await findPuzzles(game, review, "b", engine);
    engine.close();
    return { review: trimReview(review), found };
  }));
  // Black's costliest mistake that makes a puzzle.
  const puzzle = [...immortal!.found].sort((a, b) => immortal!.review.moves[b.ply]!.loss - immortal!.review.moves[a.ply]!.loss)[0]!;
  return { opera: opera!.review, puzzle: { ...puzzle, move: immortal!.review.moves[puzzle.ply]! } };
}

const file = join(import.meta.dirname, "../src/front/sample.json");
const parts = process.argv.slice(2);
const redo = (part: string) => !parts.length || parts.includes(part);
const old = parts.length ? JSON.parse(readFileSync(file, "utf8")) : {};
const [famous, patterns] = await Promise.all([redo("famous") ? makeFamous() : { opera: old.opera, puzzle: old.puzzle }, redo("patterns") ? makePatterns() : old.patterns]);
writeFileSync(file, `${JSON.stringify({ ...famous, patterns }, null, 1)}\n`);
