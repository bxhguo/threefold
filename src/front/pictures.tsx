// The front page's pictures of the app, drawn once when the site is built. Every figure in them comes from sample.json, which the app's own code made.
import { Chess, type Color } from "chess.js";
import type { CSSProperties, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { adjustForRating } from "../analysis/accuracy.ts";
import { type GameReview, isError, isTurningPoint, type MoveReview } from "../analysis/analyze.ts";
import book from "../analysis/book.json" with { type: "json" };
import { ENGINE, PATTERNS, PRACTICE } from "../analysis/constants.ts";
import { type Game, parseGame } from "../analysis/game.ts";
import { explain, sanLine } from "../analysis/reasons.ts";
import { toMove } from "../analysis/threats.ts";
import type { Phase } from "../patterns/facts.ts";
import { LogoMark, Mark, type MarkId, markIds, markName, Piece } from "../ui/art.tsx";
import { Arrow, Badge, isLight, SQUARES, StillBoard } from "../ui/StillBoard.tsx";
import { colour, markOf, moveNumber, openingName, phaseName, verdict } from "../ui/words.ts";
import { IMMORTAL } from "./famous.ts";
import { opera } from "./opera.ts";
import sample from "./sample.json" with { type: "json" };

const immortal = parseGame(IMMORTAL);
const puzzle = sample.puzzle as unknown as { ply: number; best: MoveReview["best"]; move: MoveReview };
const { patterns } = sample;

const LINE = 5;
const minus = (n: number) => `${n > 0 ? "−" : "+"}${points(Math.abs(n))}`;
const points = (n: number) => n.toFixed(1);
const percent = (n: number) => `${Math.round(n)}%`;
const numbered = (ply: number, san: string) => `${moveNumber(ply, "w")}${ply % 2 ? "" : " "}${san}`;

const Moves = ({ sans, ply }: { sans: string[]; ply: number }) =>
  sans.map((san, i) => <span key={i}>{(i === 0 || (ply + i) % 2 === 0) && `${moveNumber(ply + i, "w")}${(ply + i) % 2 ? "" : " "}`}{i ? san : <b>{san}</b>} </span>);

const uciOf = ({ from, to }: { from: string; to: string }) => from + to;

/** What the review page says about one move. */
function Verdict({ game, move, as: Heading }: { game: Game; move: MoveReview; as: "h2" | "h3" }) {
  const played = game.moves[move.ply]!;
  const mark = markOf(move);
  const reasons = move.grade === "best" ? null : explain(played, move, "the");
  return (
    <div className="says">
      <Heading><Mark id={mark} named={false} />{numbered(move.ply, move.san)} <span>{verdict[mark]}</span></Heading>
      <p>{colour[move.color]}'s win chance <b>{percent(move.winBefore)}</b>{Math.round(move.winBefore) !== Math.round(move.winAfter) && <> to <b>{percent(move.winAfter)}</b></>}{reasons?.problem && `. ${reasons.problem}`}</p>
      {reasons && <dl><dt>Best</dt><dd><Moves sans={sanLine(played.before, move.best.pv, LINE)} ply={move.ply} /></dd><dt>Why</dt><dd>{reasons.why}</dd></dl>}
    </div>
  );
}

/** Where each piece of a game stands after every half-move, or null once it's taken, so a page can slide it there. */
function follow({ moves }: Game) {
  const men = new Chess(moves[0]!.before).board().flat().flatMap((man) => (man ? [{ code: man.color + man.type.toUpperCase(), at: [man.square as string | null] }] : []));
  for (const [ply, move] of moves.entries()) {
    for (const man of men) man.at.push(man.at[ply]!);
    const on = (square: string) => men.find((man) => man.at[ply] === square);
    const hop = (from: string, to: string) => { on(from)!.at[ply + 1] = to; };
    const taken = on(move.to);
    if (taken) taken.at[ply + 1] = null;
    hop(move.from, move.to);
    const rank = move.from[1];
    if (move.san.startsWith("O-O-O")) hop(`a${rank}`, `d${rank}`);
    else if (move.san.startsWith("O-O")) hop(`h${rank}`, `f${rank}`);
    // shortcut: no en passant or promotion, the Opera Game has neither. This check stops the build for a game that does.
    const seen = new Chess(move.after).board().flat().flatMap((man) => (man ? [man.square + man.color + man.type.toUpperCase()] : [])).sort().join();
    if (seen !== men.flatMap(({ code, at }) => (at[ply + 1] ? [at[ply + 1] + code] : [])).sort().join()) throw new Error(`Lost track of a piece at ${move.san}`);
  }
  return men;
}

const xy = (square: string): [number, number] => [square.charCodeAt(0) - 97, 8 - Number(square[1])];
const men = follow(opera.game);
const { whiteWin, moves: judged } = opera.review;
const last = judged.length;
const place = (square: string): CSSProperties => ({ transform: `translate(${xy(square)[0] * 100}px, ${xy(square)[1] * 100}px)` });
const DARK = Array.from({ length: 64 }, (_, i) => [i % 8, i >> 3] as const).filter(([x, y]) => (x + y) % 2);
/** The Opera Game on one board: the squares and marks of every move are here, and horizon.ts shows one move's at a time. */
const Stage = () => (
  <svg className="still" viewBox="0 0 800 800" role="img" aria-label="The Opera Game on a board that follows the graph">
    <path fill={SQUARES.light} d="M0 0h800v800H0z" />
    <path fill={SQUARES.dark} d={DARK.map(([x, y]) => `M${x * 100} ${y * 100}h100v100h-100z`).join("")} />
    {judged.map(({ ply, uci }) => (
      <g key={ply} data-ply={ply + 1}>{[uci.slice(0, 2), uci.slice(2, 4)].map((square) => <rect key={square} x={xy(square)[0] * 100} y={xy(square)[1] * 100} width="100" height="100" fill={isLight(square) ? SQUARES.lightMoved : SQUARES.darkMoved} />)}</g>
    ))}
    {men.map(({ code, at }, i) => <g key={i} className="man" style={place(at[0]!)}><svg width="100" height="100"><Piece code={code} /></svg></g>)}
    {judged.map((move) => (
      <g key={move.ply} data-ply={move.ply + 1}>
        {move.grade !== "best" && markOf(move) !== "book" && <Arrow from={xy(move.best.pv[0]!.slice(0, 2))} to={xy(move.best.pv[0]!.slice(2, 4))} />}
        <Badge at={xy(move.uci.slice(2, 4))} mark={markOf(move)} />
      </g>
    ))}
  </svg>
);
const Horizon = () => (
  <>
    <svg viewBox={`0 0 ${last} 100`} preserveAspectRatio="none" aria-hidden="true"><path d={`M0 0L${whiteWin.map((white, i) => `${i} ${(100 - white).toFixed(1)}`).join("L")}V0z`} /></svg>
    {judged.filter((move) => !["best", "excellent", "good", "book", "forced"].includes(markOf(move))).map((move) => (
      <span key={move.ply} className="event" style={{ left: `${((move.ply + 1) / last) * 100}%`, top: `${100 - whiteWin[move.ply + 1]!}%` }}><Mark id={markOf(move)} named={false} /></span>
    ))}
  </>
);
const Says = () => (
  <>
    <div data-ply="0" className="on"><div className="says"><h2>The Opera Game, 1858</h2><p>Paul Morphy has White. Drag along the edge between black and white to play it through.</p></div></div>
    {judged.map((move) => <div key={move.ply} data-ply={move.ply + 1}><Verdict game={opera.game} move={move} as="h2" /></div>)}
  </>
);
const game = JSON.stringify({
  win: whiteWin.map((n) => Number(n.toFixed(1))),
  men: men.map(({ at }) => at.map((square) => (square ? xy(square) : 0))),
  said: ["Start of the game", ...judged.map((move) => `${numbered(move.ply, move.san)} ${verdict[markOf(move)]}, White's win chance ${percent(move.color === "w" ? move.winAfter : 100 - move.winAfter)}`)],
  stop: judged.find(isError)!.ply + 1,
});

function Graph({ review, ply }: { review: GameReview; ply: number }) {
  const last = review.whiteWin.length - 1;
  return (
    <div className="line">
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path d={`M0 100L${review.whiteWin.map((white, i) => `${(i / last) * 1000} ${100 - white}`).join("L")}L1000 100z`} /></svg>
      <i style={{ left: `${(ply / last) * 100}%` }} />
      {review.moves.filter(isTurningPoint).map((move) => (
        <span key={move.ply} style={{ left: `${((move.ply + 1) / last) * 100}%`, top: `calc(${100 - review.whiteWin[move.ply + 1]!}% ${move.color === "w" ? "+" : "-"} 8px)` }}><Mark id={markOf(move)} named={false} /></span>
      ))}
    </div>
  );
}

const accuracy = (color: Color) => adjustForRating(opera.review.accuracy[color === "w" ? "white" : "black"]!, undefined).toFixed(1);
const marksOf = (color: Color, id: MarkId) => opera.review.moves.filter((move) => move.color === color && markOf(move) === id).length;

/** 8. Nc3, where Morphy leaves a pawn he could have taken. */
const SHOWN = 14;
const shown = opera.review.moves[SHOWN]!;
const Review = () => (
  <>
    <div className="shot__board"><StillBoard fen={opera.game.moves[SHOWN]!.after} bottom="w" played={shown.uci} mark={markOf(shown)} better={shown.best.pv[0]} /></div>
    <div className="shot__side">
      <Verdict game={opera.game} move={shown} as="h3" />
      <Graph review={opera.review} ply={SHOWN + 1} />
      <table className="tally">
        <thead><tr><th>Moves</th><th>White</th><th>Black</th></tr></thead>
        <tbody>
          <tr><th>Accuracy</th><td>{accuracy("w")}</td><td>{accuracy("b")}</td></tr>
          {markIds.filter((id) => marksOf("w", id) !== marksOf("b", id)).slice(0, 5).map((id) => <tr key={id}><th><Mark id={id} named={false} />{markName(id)}</th><td>{marksOf("w", id)}</td><td>{marksOf("b", id)}</td></tr>)}
        </tbody>
      </table>
    </div>
  </>
);

const usual = patterns.overall.average;
type Leak = (typeof patterns.leaks)[number];
const placeOf = ({ phase, group }: Leak) => (phase ? `in the ${phase}` : `in the ${openingName(group as { family: string; side: Color })}`);
const Leaks = () => (
  <ul className="rows">
    {([...patterns.leaks.slice(0, 2), ...patterns.strengths.slice(0, 2)] as Leak[]).map((finding) => {
      const { average, cost, games, clear } = finding.group;
      return <li key={placeOf(finding)}><span>You lose {cost > 0 ? "" : "only "}{points(average)} a move {placeOf(finding)}.<small>{clear ? `${games} games` : `${games} games, maybe chance`}</small></span><b>{minus(cost)}</b></li>;
    })}
  </ul>
);
function Phases() {
  const longest = Math.max(...patterns.phases.map(({ group }) => group.average));
  const width = (n: number) => `${(n / longest) * 100}%`;
  return (
    <ul className="rows rows--bars">
      {patterns.phases.map(({ phase, group }) => <li key={phase}><span>{phaseName[phase as Phase]}</span><i><u style={{ width: width(group.average) }} /><s style={{ left: width(usual) }} /></i><b>{points(group.average)}</b></li>)}
    </ul>
  );
}
const Openings = () => (
  <ul className="rows">
    {patterns.openings.filter(({ games }) => games >= PATTERNS.minGames).map(({ family, side, results: { won, drawn, lost }, average }) => (
      <li key={family}><span>{openingName({ family, side: side as Color })}<small>{won} won, {drawn} drawn, {lost} lost</small></span><b>{points(average)}</b></li>
    ))}
  </ul>
);
const panels = [
  { id: "leaks", name: "Leaks and strengths", unit: "Points a game", panel: <Leaks /> },
  { id: "phases", name: "Game phase", unit: `Lost a move, usual ${points(usual)}`, panel: <Phases /> },
  { id: "openings", name: "Openings", unit: "Lost a move", panel: <Openings /> },
];
const Pills = () => (
  <fieldset className="pills">
    <legend className="visually-hidden">Choose a pattern</legend>
    {panels.map(({ id, name }, i) => <label key={id}><input type="radio" name="pattern" value={id} defaultChecked={!i} /><span>{name}</span></label>)}
  </fieldset>
);
const Panels = () => panels.map(({ id, name, unit, panel }) => <div key={id} className="panel" data-for={id}><h3>{name} <small>{unit}</small></h3>{panel}</div>);

const missed = immortal.moves[puzzle.ply]!;
const right = sanLine(missed.before, puzzle.best.pv, 1)[0]!;
const reasons = explain(missed, { loss: puzzle.move.loss, best: puzzle.best, played: puzzle.move.played }, "your");
const solved = (() => {
  const chess = new Chess(missed.before);
  chess.move(toMove(puzzle.best.pv[0]!));
  return chess.fen();
})();
const Before = () => (
  <>
    <StillBoard fen={missed.after} bottom="b" played={uciOf(missed)} mark={markOf(puzzle.move)} />
    <p><b>Played:</b> {numbered(puzzle.ply, missed.san)}, from {percent(puzzle.move.winBefore)} to {percent(puzzle.move.winAfter)}.</p>
  </>
);
const After = () => (
  <>
    <StillBoard fen={solved} bottom="b" played={puzzle.best.pv[0]!} mark="best" />
    <p><b>Solved:</b> {numbered(puzzle.ply, right)}. {reasons.why}</p>
  </>
);

const names = Object.values(book as Record<string, string | 0>).filter((name): name is string => name !== 0);

/** A sheet torn along its top and bottom, the same way every time it's built. */
function tear(seed: number): string {
  const steps = 72;
  let state = seed;
  const random = () => ((state = (state * 16807) % 2147483647) / 2147483647);
  const edge = () => {
    const slow = Array.from({ length: 10 }, random);
    return Array.from({ length: steps + 1 }, (_, i) => {
      const at = (i / steps) * 8.99;
      const wave = slow[Math.floor(at)]! * (1 - (at % 1)) + slow[Math.floor(at) + 1]! * (at % 1);
      return (wave * 13 + random() * 4).toFixed(1);
    });
  };
  const x = (i: number) => `${((i / steps) * 100).toFixed(2)}%`;
  const [top, bottom] = [edge(), edge()];
  return `polygon(${[...top.map((y, i) => `${x(i)} ${y}px`), ...bottom.map((y, i) => `${x(steps - i)} calc(100% - ${y}px)`)].join(",")})`;
}

const drawn: Record<string, ReactNode> = {
  logo: <LogoMark />,
  horizon: <Horizon />,
  stage: <Stage />,
  says: <Says />,
  review: <Review />,
  pills: <Pills />,
  panels: <Panels />,
  before: <Before />,
  after: <After />,
  days: <ol className="days">{PRACTICE.days.map((days) => <li key={days}>{days === 1 ? "1 day" : `${days} days`}</li>)}<li>Done</li></ol>,
  mate: <StillBoard fen={opera.game.moves.at(-1)!.after} bottom="w" played={opera.review.moves.at(-1)!.uci} mark="best" />,
};

/** The words on the page that have to match the app: how much is in the sample, and its rules. */
const facts: Record<string, string> = {
  games: String(patterns.games),
  openings: new Set(names).size.toLocaleString("en"),
  marks: String(markIds.length),
  engineSource: ENGINE.source,
  game,
  last: String(last),
  tearA: tear(7),
  tearB: tear(41),
  tearC: tear(93),
};

/** Fills in the front page's <!--picture:name--> and {{fact}} slots, and links to its code when the build knows where that is. */
export function fillFrontPage(html: string, source: string | undefined): string {
  const missing = (name: string): never => { throw new Error(`The front page asks for "${name}", which isn't in pictures.tsx`); };
  return html
    .replace("<!--source-->", source ? `<a href="${source}">Get its code</a>. ` : "")
    .replace(/<!--picture:([\w-]+)-->/g, (_, name: string) => (name in drawn ? renderToStaticMarkup(drawn[name]) : missing(name)))
    .replace(/\{\{(\w+)\}\}/g, (_, name: string) => facts[name] ?? missing(name));
}
