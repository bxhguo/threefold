import type { Color } from "chess.js";
import { PATTERNS as P } from "../analysis/constants.ts";
import { type Clock, CLOCKS, type GameFacts, type Mistake, type MistakeGroup, MISTAKES, type MoveFact, type Phase, PHASES } from "./facts.ts";

/** Some of my moves and how they compare with my usual. */
export interface Group {
  /** The moves the average is made of. */
  moves: MoveFact[];
  /** Games those moves come from. */
  games: number;
  /** Win chance lost per move. */
  average: number;
  /** Win chance a game that this group costs me beyond my usual. Below 0 means it saves me some. */
  cost: number;
  /** False when the cost is small enough to be chance, given how much my games vary. */
  clear: boolean;
}

export interface OpeningGroup extends Group {
  family: string;
  side: Color;
  results: { won: number; drawn: number; lost: number };
  /** My average win chance before my 12th move, and how many games got that far. */
  winAtMove12: number | null;
  gamesAtMove12: number;
}

export type Finding =
  | { kind: "phase"; phase: Phase; group: Group }
  | { kind: "clock"; clock: Clock; group: Group }
  | { kind: "opening"; group: OpeningGroup };

/** Everything here includes groups with too few games. Leave those out with `enough` before showing any. */
export interface Patterns {
  games: number;
  overall: Group;
  phases: { phase: Phase; group: Group }[];
  clocks: { clock: Clock; group: Group }[];
  /** Most games first. */
  openings: OpeningGroup[];
  /** Ranked by cost, and only from groups with enough games. */
  leaks: Finding[];
  strengths: Finding[];
  /** Games I was winning, and the move in each one that I didn't win where the most was lost after that. */
  winning: { games: number; lost: number; drawn: number; slips: MoveFact[] };
  mistakes: { group: MistakeGroup; moves: MoveFact[]; games: number; types: MistakeCount[] }[];
}

export interface MistakeCount {
  type: Mistake;
  moves: MoveFact[];
  games: number;
}

export const enough = ({ games }: { games: number }) => games >= P.minGames;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => (values.length ? sum(values) / values.length : 0);
const gamesIn = (moves: MoveFact[]) => new Set(moves.map((move) => move.gameId)).size;
const biggestLoss = (moves: MoveFact[]) => moves.reduce((worst, move) => (move.loss > worst.loss ? move : worst));

/** In a game I was winning and didn't win, the move that lost the most after that. */
export const slipOf = ({ winningFrom, outcome, moves }: GameFacts): MoveFact | null =>
  winningFrom === null || outcome === null || outcome === "Won" ? null : biggestLoss(moves.filter((move) => move.ply >= winningFrom));

/** Number of moves and their total loss in each game. */
function perGame(moves: MoveFact[]) {
  const totals = new Map<string, { moves: number; loss: number }>();
  for (const { gameId, loss } of moves) {
    const total = totals.get(gameId) ?? { moves: 0, loss: 0 };
    totals.set(gameId, { moves: total.moves + 1, loss: total.loss + loss });
  }
  return totals;
}

/** Works out the patterns in games of one kind. Bullet, blitz, rapid and daily must never be mixed. */
export function findPatterns(games: GameFacts[]): Patterns {
  const all = games.flatMap((game) => game.moves);
  const counted = all.filter((move) => move.counted);
  const usual = mean(counted.map((move) => move.loss));
  const countedPerGame = perGame(counted);
  const nothing = { moves: 0, loss: 0 };

  /**
   * How far the cost could be off by chance. Moves in one game aren't independent, so this measures how much
   * each whole game pulls the cost up or down, including through my usual loss.
   */
  const standardError = (moves: MoveFact[]) => {
    const inGroup = perGame(moves);
    const share = moves.length / counted.length;
    const pulls = games.map(({ id }) => {
      const group = inGroup.get(id) ?? nothing;
      const game = countedPerGame.get(id) ?? nothing;
      return group.loss - usual * group.moves - share * (game.loss - usual * game.moves);
    });
    const middle = mean(pulls);
    return Math.sqrt(sum(pulls.map((pull) => (pull - middle) ** 2)) / (games.length - 1) / games.length);
  };

  const group = (moves: MoveFact[]): Group => {
    const average = mean(moves.map((move) => move.loss));
    const cost = moves.length ? ((average - usual) * moves.length) / games.length : 0;
    const clear = moves.length > 0 && games.length > 1 && Math.abs(cost) > 1e-9 && Math.abs(cost) >= P.clearFrom * standardError(moves);
    return { moves, games: gamesIn(moves), average, cost, clear };
  };

  const phases = PHASES.map((phase) => ({ phase, group: group(counted.filter((move) => move.phase === phase)) }));
  const clocks = CLOCKS.map((clock) => ({ clock, group: group(counted.filter((move) => move.clock === clock)) }));

  const byOpening = new Map<string, GameFacts[]>();
  for (const game of games) {
    if (!game.family) continue;
    const key = `${game.side} ${game.family}`;
    byOpening.set(key, [...(byOpening.get(key) ?? []), game]);
  }
  const openings = [...byOpening.values()].map((played): OpeningGroup => {
    const { family, side } = played[0]!;
    const starts = played.map((game) => game.winAtMove12).filter((win) => win !== null);
    const count = (outcome: string) => played.filter((game) => game.outcome === outcome).length;
    return {
      ...group(played.flatMap((game) => game.moves).filter((move) => move.counted)),
      games: played.length,
      family: family!,
      side,
      results: { won: count("Won"), drawn: count("Draw"), lost: count("Lost") },
      winAtMove12: starts.length ? mean(starts) : null,
      gamesAtMove12: starts.length,
    };
  }).sort((a, b) => b.games - a.games);

  const ranked: Finding[] = [
    ...phases.map((entry) => ({ kind: "phase" as const, ...entry })),
    ...clocks.map((entry) => ({ kind: "clock" as const, ...entry })),
    ...openings.map((group) => ({ kind: "opening" as const, group })),
  ].filter(({ group }) => enough(group) && Math.abs(group.cost) > 1e-9).sort((a, b) => b.group.cost - a.group.cost);

  const winning = games.filter((game) => game.winningFrom !== null && game.outcome !== null);
  const thrownAway = winning.filter((game) => game.outcome !== "Won");
  return {
    games: games.length,
    overall: group(counted),
    phases,
    clocks,
    openings,
    leaks: ranked.filter(({ group }) => group.cost > 0).slice(0, P.leaks),
    strengths: ranked.filter(({ group }) => group.cost < 0).reverse().slice(0, P.strengths),
    winning: {
      games: winning.length,
      lost: thrownAway.filter((game) => game.outcome === "Lost").length,
      drawn: thrownAway.filter((game) => game.outcome === "Draw").length,
      slips: thrownAway.map((game) => slipOf(game)!),
    },
    mistakes: (Object.keys(MISTAKES) as MistakeGroup[]).map((group) => {
      const types = MISTAKES[group].map((type): MistakeCount => {
        const moves = all.filter((move) => move.mistake === type);
        return { type, moves, games: gamesIn(moves) };
      });
      const moves = types.flatMap((type) => type.moves);
      return { group, moves, games: gamesIn(moves), types };
    }),
  };
}
