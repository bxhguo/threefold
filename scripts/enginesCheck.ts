// Times the same pile of searches with different numbers of engines, and an open game beside them.
// Run it outside the browser, because browsers slow hidden pages down.
import { parseGame, uci } from "../src/analysis/game.ts";
import type { Engine } from "../src/engine/engine.ts";
import { GAMES } from "../tests/helpers/games.ts";
import { startNodeEngine } from "../tests/helpers/nodeEngine.ts";

const games = Object.values(GAMES).map((pgn) => parseGame(pgn).moves.map(uci));
/** 24 jobs of 5 positions in a row, like stretches of real games. */
const jobs = Array.from({ length: 24 }, (_, i) => {
  const moves = games[i % games.length]!;
  const from = 4 + Math.floor(i / games.length) * 4;
  return Array.from({ length: 5 }, (_, n) => moves.slice(0, Math.min(from + n, moves.length - 1)));
});

async function run(engine: Engine, queue: string[][][]) {
  for (let job = queue.shift(); job; job = queue.shift()) {
    await engine.newGame();
    for (const moves of job) await engine.search({ moves }, { depth: 14 });
  }
}

const engines = await Promise.all(Array.from({ length: 8 }, startNodeEngine));
const open = await startNodeEngine();
// Gets every engine's code compiled before any timing.
await Promise.all([...engines, open].map((engine) => run(engine, [jobs[0]!])));

const pile: Record<string, string[]> = {};
const beside: Record<string, string[]> = {};
for (const count of [8, 4, 6, 2, 3, 3, 2, 6, 4, 8]) {
  const queue = [...jobs];
  const start = performance.now();
  await Promise.all(engines.slice(0, count).map((engine) => run(engine, queue)));
  (pile[`${count} engines`] ??= []).push(((performance.now() - start) / 1000).toFixed(1));
}
for (const count of [8, 0, 4, 2, 2, 4, 0, 8]) {
  const queue = Array.from({ length: 20 }, () => jobs).flat();
  const running = engines.slice(0, count).map((engine) => run(engine, queue));
  await open.newGame();
  const start = performance.now();
  for (const ply of [10, 16, 22]) await open.search({ moves: games[0]!.slice(0, ply) }, { depth: 17 });
  (beside[`beside ${count}`] ??= []).push(((performance.now() - start) / 1000).toFixed(1));
  queue.length = 0;
  await Promise.all(running);
}
console.log("seconds for the same pile of work:", pile);
console.log("seconds for three deep searches in an open game:", beside);
for (const engine of [...engines, open]) engine.close();
process.exit();
