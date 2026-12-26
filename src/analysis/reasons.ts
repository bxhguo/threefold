import { Chess, type Move, type PieceSymbol, type Square } from "chess.js";
import type { Line } from "../engine/engine.ts";
import { exchangeGain, pieceValue, promotionGain } from "./captureCheck.ts";
import { CP_LIMIT, PATTERNS, REASONS } from "./constants.ts";
import { mateInOne, other, pass, type Swing, swing, toMove, winnable } from "./threats.ts";

const NAMES: Record<PieceSymbol, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** Whose pieces the mover's are, for the person reading. */
export type Whose = "your" | "their" | "the";
const theirs: Record<Whose, Whose> = { your: "their", their: "your", the: "the" };

/** Turns the engine's UCI moves into the usual notation. */
export function sanLine(fen: string, pv: string[], count: number): string[] {
  const chess = new Chess(fen);
  return pv.slice(0, count).map((m) => chess.move(toMove(m)).san);
}

export interface Judged {
  loss: number;
  best: Line;
  played: Line;
}

const wins = ({ mate }: Line) => mate !== null && mate > 0;
const loses = ({ mate }: Line) => mate !== null && mate < 0;
const plain = (san: string) => san.replace(/[+#]$/, "");
const piecesLeft = (fen: string) => fen.split(" ")[0]!.replace(/[^nbrq]/gi, "").length;

/** Names what a line wins when that's one or two pieces, or one piece for another. */
function haul({ gain, won, lost }: Swing): string {
  const [took, gave] = [won[0]?.captured, lost[0]?.captured];
  if (won.length === 1 && took && !won[0]!.promotion) {
    if (!lost.length) return `a ${NAMES[took]}`;
    if (lost.length === 1 && gave && !lost[0]!.promotion) return `a ${NAMES[took]} for a ${NAMES[gave]}`;
  }
  const second = won[1]?.captured;
  if (won.length === 2 && !lost.length && took && second && !won.some((m) => m.promotion)) {
    if (took === second) return `two ${NAMES[took]}s`;
    const [more, less] = pieceValue(took) >= pieceValue(second) ? [took, second] : [second, took];
    return `a ${NAMES[more]} and a ${NAMES[less]}`;
  }
  return gain === 1 ? "a pawn" : `material worth ${gain} pawns`;
}

/** One sentence on what was wrong with a move, or null when no simple rule fits. */
function problemWith(move: Move, chosen: Move, { loss, best, played }: Judged, whose: Whose): string | null {
  if (loses(played) && !loses(best)) {
    const reply = sanLine(move.before, played.pv, 2)[1];
    return reply?.endsWith("#") ? `Allows ${plain(reply)}, which is checkmate.` : `Allows a forced mate in ${-played.mate!}.`;
  }
  if (loss < REASONS.minLoss) return null;

  // What a move takes makes up for what it leaves behind, unless the best move takes the same thing.
  const same = takeTheSame(move, chosen);
  // A piece left to be taken, but only when the engine's own reply takes it.
  const after = new Chess(move.after);
  const target = played.pv[1]?.slice(2, 4) as Square | undefined;
  const hanging = target && after.get(target);
  if (hanging && hanging.color === move.color && hanging.type !== "p") {
    if (exchangeGain(after, target) - (same ? 0 : pieceValue(move.captured)) >= REASONS.minMaterial) {
      return `Leaves ${whose} ${NAMES[hanging.type]} on ${target} to be taken.`;
    }
  }
  const lost = cost(move, played, same);
  return lost.gain > Math.max(0, cost(chosen, best, same).gain) ? `Loses ${haul(lost)} in the next few moves.` : null;
}

const takeTheSame = (a: Move, b: Move) => a.captured !== undefined && a.captured === b.captured && a.to === b.to;

/** What the other side wins after a move. */
const cost = (move: Move, { pv }: Line, skipFirst: boolean) =>
  skipFirst ? swing(move.after, pv.slice(1), REASONS.lineLength, other(move.color)) : swing(move.before, pv, REASONS.lineLength + 1, other(move.color));

interface Idea {
  /** Two moves with the same key do the same thing, so it can't be why one is better. */
  key: string;
  /** Follows the move, as in "Nf3 develops your knight". */
  text: string;
  /** About material, a threat or checkmate, so a general idea after it would be padding. */
  concrete: boolean;
}

const CENTRE = new Set(["d4", "e4", "d5", "e5"]);
const HOME: Partial<Record<PieceSymbol, string>> = { n: "bg", b: "cf" };
const fromCentre = (square: string) => Math.max(Math.abs(square.charCodeAt(0) - 100.5), Math.abs(Number(square[1]) - 4.5));

function pawnsOn(chess: Chess, files: string[]) {
  return chess.board().flat().filter((p) => p?.type === "p" && files.includes(p.square[0]!)).map((p) => p!);
}

/** What both sides threaten before a move, which every move from there is compared with. */
function threatsBefore(fen: string) {
  const before = new Chess(fen);
  // What the other side would do if the move were skipped. There's no skipping a check.
  const danger = before.inCheck() ? null : pass(fen);
  return { before, theirMate: danger && mateInOne(danger), atRisk: danger && winnable(danger), mate: mateInOne(before), targets: winnable(before) };
}

/** What a move does that can be seen on the board, the most important first. */
function ideas(move: Move, line: Line, whose: Whose, { before, theirMate, atRisk, mate, targets }: ReturnType<typeof threatsBefore>): Idea[] {
  const found: Idea[] = [];
  const add = (key: string, text: string) => found.push({ key, text, concrete: true });
  const general = (key: string, text: string) => found.push({ key, text, concrete: false });
  const enemy = theirs[whose];
  const after = new Chess(move.after);
  const name = NAMES[move.piece];
  const gain = swing(move.before, line.pv, REASONS.lineLength, move.color).gain;

  // A check has to be answered first, so it only puts off what the other side was going to do.
  const check = after.inCheck();
  if (theirMate && !check && !mateInOne(after)) add("stop mate", `stops ${plain(theirMate)}, which would be checkmate`);

  if (move.promotion) add("promote", `promotes to a ${NAMES[move.promotion]}`);
  if (move.captured) {
    const net = pieceValue(move.captured) + promotionGain(move) - exchangeGain(new Chess(move.after), move.to);
    const taken = NAMES[move.captured];
    const key = `take ${move.to}`;
    if (net > 0 && gain > 0) add(key, net === pieceValue(move.captured) ? `wins a ${taken}` : `wins a ${taken} for a ${name}`);
    else if (net === 0 && pieceValue(move.piece) === pieceValue(move.captured)) add(key, move.piece === move.captured ? `trades ${taken}s` : `trades a ${name} for a ${taken}`);
    else add(key, `takes the ${taken} on ${move.to}`);
  }

  if (atRisk) {
    const saved = [...atRisk]
      .filter(([square, worth]) => {
        const type = before.get(square)!.type;
        return (!check || square === move.from) && (type === "p" || worth >= REASONS.minMaterial) && !exchangeGain(new Chess(move.after), square === move.from ? move.to : square);
      })
      .sort((a, b) => b[1] - a[1])[0];
    if (saved) {
      const [square] = saved;
      const piece = NAMES[before.get(square)!.type];
      add(`save ${square}`, square === move.from ? `moves ${whose} ${piece} out of danger` : `keeps ${whose} ${piece} on ${square} safe`);
    }
  }

  if (!after.isGameOver()) {
    const next = pass(move.after);
    const fresh = [...winnable(next)]
      .filter(([square, worth]) => worth >= REASONS.minMaterial && !targets.has(square))
      .sort((a, b) => b[1] - a[1])
      .map(([square]) => ({ square, text: `${enemy} ${NAMES[next.get(square)!.type]} on ${square}` }));
    const threat = check ? undefined : mateInOne(next);
    if (threat && !mate) add("threaten mate", `threatens ${plain(threat)}, which would be checkmate`);
    if (check && fresh.length) add("fork", `gives check and attacks ${fresh[0]!.text}`);
    else if (fresh.length > 1) add("fork", `attacks ${fresh[0]!.text} and ${fresh[1]!.text} at once`);
    else if (fresh[0]) {
      const { square, text } = fresh[0];
      // A piece of the same kind can take back the other way, so that's an offer more than a threat.
      const offer = next.get(square)!.type === move.piece && after.moves({ square, verbose: true }).some(({ to }) => to === move.to);
      add(`attack ${square}`, offer ? `offers to trade ${name}s` : `attacks ${text}`);
    }
  }

  if (move.isKingsideCastle() || move.isQueensideCastle()) general("castle", `gets ${whose} king to safety and brings the rook into play`);
  const opening = Number(move.before.split(" ")[5]) <= PATTERNS.openingMoves;
  const homeRank = move.color === "w" ? "1" : "8";
  if (opening && HOME[move.piece]?.includes(move.from[0]!) && move.from[1] === homeRank) general("develop", `develops ${whose} ${name}`);
  if (move.piece === "p") {
    const ahead = pawnsOn(after, [-1, 0, 1].map((d) => String.fromCharCode(move.to.charCodeAt(0) + d)))
      .filter((p) => p.color !== move.color && (Number(p.square[1]) - Number(move.to[1])) * (move.color === "w" ? 1 : -1) > 0);
    if (!ahead.length && !move.promotion) general("passed pawn", `pushes ${whose} passed pawn closer to promoting`);
    else if (opening && CENTRE.has(move.to)) general("centre", "takes space in the centre");
  }
  if (move.piece === "r" && move.from[0] !== move.to[0]) {
    const [here, there] = [pawnsOn(before, [move.from[0]!]), pawnsOn(after, [move.to[0]!])];
    const mine = (pawns: typeof here) => pawns.some((p) => p.color === move.color);
    if (!mine(there) && mine(here)) general("file", `puts ${whose} rook on the ${there.length ? "half-open" : "open"} ${move.to[0]}-file`);
  }
  if (move.piece === "k" && piecesLeft(move.before) <= PATTERNS.endgamePieces && !/q/i.test(move.before.split(" ")[0]!) && fromCentre(move.to) < fromCentre(move.from)) {
    general("king", `brings ${whose} king towards the centre, where it helps in an endgame`);
  }
  if (!after.isGameOver() && !check && !before.inCheck() && "nbrq".includes(move.piece)) {
    const [was, now] = [before.moves({ square: move.from }).length, pass(move.after).moves({ square: move.to }).length];
    if (now - was >= REASONS.moreSquares) general("active", `gives ${whose} ${name} more room, with ${now} squares to go to instead of ${was}`);
  }
  return found;
}

export interface Explanation {
  /** What was wrong with the move played, when a simple rule fits. */
  problem: string | null;
  /** Why the engine's move is better. */
  why: string;
}

/**
 * Explains a move that wasn't the best. It only says what can be checked on the board or in the engine's
 * lines, and leaves out anything both moves do, because a guess would be worse than nothing.
 */
export function explain(move: Move, judged: Judged, whose: Whose): Explanation {
  const chosen = new Chess(move.before).move(toMove(judged.best.pv[0]!));
  const problem = problemWith(move, chosen, judged, whose);
  return { problem, why: whyBest(move, chosen, judged, whose, problem !== null) };
}

function whyBest(move: Move, chosen: Move, { loss, best, played }: Judged, whose: Whose, hasProblem: boolean): string {
  const san = plain(chosen.san);
  const [mate, own] = [best.mate, played.mate];
  if (wins(best)) {
    if (mate === 1) return `${san} is checkmate.`;
    return wins(played) && own! > mate! ? `${san} mates in ${mate}, instead of ${own}.` : `${san} forces checkmate in ${mate}.`;
  }
  if (loses(best) && loses(played)) {
    return mate! < own! ? `${san} holds out longer, with mate in ${-mate!} instead of ${-own!}.` : "Checkmate can't be stopped either way.";
  }

  const threats = threatsBefore(move.before);
  const shared = new Set(ideas(move, played, whose, threats).map(({ key }) => key));
  let mine = ideas(chosen, best, whose, threats).filter(({ key }) => !shared.has(key));
  const same = takeTheSame(move, chosen);

  const [could, did] = [best, played].map(({ pv }) => swing(move.before, pv, REASONS.lineLength, move.color)) as [Swing, Swing];
  if (!same && !mine.some(({ text }) => text.startsWith("wins")) && could.gain > Math.max(0, did.gain)) {
    // Taking something is already part of what the line wins.
    mine = mine.filter(({ key }) => key !== `take ${chosen.to}`);
    mine.splice(mine[0]?.concrete ? 1 : 0, 0, { key: "line", text: `wins ${haul(could)} in a few moves`, concrete: true });
  }
  // More room is only worth saying when there's nothing better to say.
  if (mine.length > 1) mine = mine.filter(({ key }) => key !== "active");
  if (hasProblem && !mine[0]?.concrete && (loses(played) || cost(chosen, best, same).gain <= 0)) {
    return `${san} avoids that${mine[0] && mine[0].key !== "active" ? `, and ${mine[0].text}` : ""}.`;
  }
  const said = mine[0]?.concrete ? mine.filter(({ concrete }) => concrete) : mine;
  if (said.length) return `${san} ${said.slice(0, 2).map(({ text }) => text).join(", and ")}.`;

  const gap = (best.cp - played.cp) / 100;
  if (gap < 0.1) return `The engine rates ${san} and ${plain(move.san)} about the same.`;
  if (loss < REASONS.closeLoss && Math.abs(best.cp) >= REASONS.decided) {
    return `Both moves ${best.cp > 0 ? "keep a winning" : "leave a losing"} position. The engine likes ${san} a little more.`;
  }
  // Scores stop at the limit, so past it there's no telling how much better.
  const capped = Math.max(Math.abs(best.cp), Math.abs(played.cp)) >= CP_LIMIT;
  const pawns = gap.toFixed(1) === "1.0" ? "1.0 pawn" : `${gap.toFixed(1)} pawns`;
  const rated = `The engine rates ${san} ${capped ? "much" : pawns} better`;
  return loss < REASONS.minLoss ? `${rated}, a small difference.` : `${rated}, but no simple reason stands out.`;
}
