import { expect, it, vi } from "vitest";
import { analyzeGame } from "../src/analysis/analyze.ts";
import { DEPTH } from "../src/analysis/constants.ts";
import { parseGame } from "../src/analysis/game.ts";
import { readGame } from "../src/ui/usePatterns.ts";
import { startScriptedEngine } from "./helpers/scriptedEngine.ts";

const savedReview = vi.hoisted(() => vi.fn());
vi.mock("../src/library/index.ts", () => ({ library: { savedReview } }));

it("leaves out a game whose saved review can't be read, instead of stopping", async () => {
  const pgn = "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *";
  const saved = { id: "a", pgn, kind: "blitz" as const, endedAt: 1, plies: 6, results: {} };
  const review = await analyzeGame(parseGame(pgn), await startScriptedEngine(), { depth: DEPTH.quick });
  savedReview.mockResolvedValue(review);
  expect((await readGame(saved, "w"))!.moves).toHaveLength(3);

  const damaged = structuredClone(review);
  Object.assign(damaged.moves[2]!, { grade: "blunder", loss: 30, played: { cp: 0, mate: null, pv: ["g1f3", "a1a1"] } });
  savedReview.mockResolvedValue(damaged);
  expect(await readGame(saved, "w")).toBeNull();
  savedReview.mockRejectedValue(new Error("The database is busy"));
  expect(await readGame(saved, "w")).toBeNull();
});
