import type { Color } from "chess.js";
import type { MoveReview } from "../analysis/analyze.ts";
import type { Clock, Mistake, MistakeGroup, Phase } from "../patterns/facts.ts";
import type { Pattern } from "../practice/queue.ts";
import type { MarkId } from "./art.tsx";

export const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

export const markOf = (move: MoveReview): MarkId => move.label ?? move.grade;

/** The number written before a half-move: "8." for White and "8..." for Black. */
export const moveNumber = (ply: number, first: Color) => {
  const index = first === "w" ? ply : ply + 1;
  return `${Math.floor(index / 2) + 1}${index % 2 ? "..." : "."}`;
};

export const verdict: Record<MarkId, string> = {
  brilliant: "is brilliant",
  great: "is a great move",
  best: "is the best move",
  excellent: "is excellent",
  good: "is good",
  book: "is a book move",
  forced: "is forced",
  inaccuracy: "is an inaccuracy",
  mistake: "is a mistake",
  blunder: "is a blunder",
  miss: "is a miss",
};

export const mistakeName: Record<Mistake, string> = {
  "allowed mate": "Allowed checkmate",
  "hung a piece": "Hung a piece",
  "allowed a tactic": "Lost material to a tactic",
  "lost a pawn": "Lost a pawn",
  "missed mate": "Missed checkmate",
  "missed material": "Missed winning material",
  "missed a pawn": "Missed winning a pawn",
  strategy: "Strategy",
};

export const phaseName: Record<Phase, string> = { opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };
export const clockName: Record<Clock, string> = { plenty: "Over half your time left", some: "20 to 50% left", short: "Under 20% left" };
export const groupName: Record<MistakeGroup, string> = { allowed: "Tactics you allowed", missed: "Tactics you missed", strategy: "Strategy" };
export const colour: Record<Color, string> = { w: "White", b: "Black" };
export const openingName = ({ family, side }: { family: string; side: Color }) => `${family} as ${colour[side]}`;

export function patternName(pattern: Pattern): string {
  switch (pattern.by) {
    case "phase": return phaseName[pattern.phase];
    case "clock": return clockName[pattern.clock];
    case "opening": return openingName(pattern);
    case "group": return groupName[pattern.group];
    case "mistake": return mistakeName[pattern.mistake];
    case "slip": return "Winning games that got away";
  }
}

export function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
