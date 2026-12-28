import { memo, useState } from "react";
import { describeDate, describeResult } from "../analysis/pgnFile.ts";
import { sanLine } from "../analysis/reasons.ts";
import type { MyGame } from "../library/library.ts";
import type { MoveFact } from "../patterns/facts.ts";
import type { Pattern } from "../practice/queue.ts";
import { Mark } from "./art.tsx";
import { StillBoard } from "./StillBoard.tsx";
import { LineText } from "./Panel.tsx";
import { count, mistakeName } from "./words.ts";

export interface PositionList {
  title: string;
  /** What they have in common, to practise it. */
  pattern: Pattern;
  about: string;
  moves: MoveFact[];
  /** Says how each game ended. */
  results?: boolean;
  /** How many are showing, kept here so coming back finds the same place. */
  showing?: number;
}

const PAGE = 20;
/** Half-moves of each engine line, enough to see the material the mistake types look at. */
const BEST_LENGTH = 5;

interface Props {
  list: PositionList;
  games: MyGame[];
  /** Opens a game with this many half-moves played. Returns what is wrong with it, or null if it opened. */
  open: (pgn: string, start: number) => string | null;
  practise: (pattern: Pattern) => void;
}

/** The moves behind one finding, worst first, so they can be checked. */
export function Positions({ list, games, open, practise }: Props) {
  const [showing, setShowing] = useState(list.showing ?? PAGE);
  const [problem, setProblem] = useState<string | null>(null);
  const [moves] = useState(() => [...list.moves].sort((a, b) => b.loss - a.loss));
  const byId = new Map(games.map((game) => [game.saved.id, game]));
  const puzzles = moves.filter(({ gameId, ply }) => byId.get(gameId)?.saved.puzzles?.found.some((puzzle) => puzzle.ply === ply)).length;
  const more = () => {
    list.showing = showing + PAGE;
    setShowing(list.showing);
  };
  return (
    <main className="enter positions">
      <h1>{list.title}</h1>
      <p>{list.about}</p>
      <p><small>Biggest losses first. The grades come from the Quick review, so the Full check that starts when you open a game can change them.</small></p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {puzzles > 0 && <button className="btn main" onClick={() => practise(list.pattern)}>Practise {count(puzzles, "puzzle")} from these</button>}
      <section className="list">
        {moves.slice(0, showing).map((fact) => {
          const game = byId.get(fact.gameId);
          return game && <Row key={`${fact.gameId} ${fact.ply}`} fact={fact} game={game} results={list.results} open={() => setProblem(open(game.saved.pgn, fact.ply + 1))} />;
        })}
      </section>
      {showing < moves.length && <button className="btn" onClick={more}>Show more <small>{count(moves.length - showing, "move")} left</small></button>}
    </main>
  );
}

const Row = memo(
  function Row({ fact, game: { headers }, results, open }: { fact: MoveFact; game: MyGame; results?: boolean; open: () => void }) {
    const { side, number, san, uci, before, best, played, grade, loss, winBefore, mistake } = fact;
    const them = (side === "w" ? headers.Black : headers.White) || "Unknown";
    const [from, to] = [Math.round(winBefore), Math.round(winBefore - loss)];
    const isBest = best.pv[0] === uci || loss === 0;
    // LineText counts half-moves from White's first, and the move number says where this one is.
    const ply = (number - 1) * 2 + (side === "w" ? 0 : 1);
    return (
      <button onClick={open}>
        <StillBoard fen={before} bottom={side} played={uci} better={isBest ? undefined : best.pv[0]} />
        <span className="what">
          <span className="move">
            <Mark id={grade} /> <b>{number}{side === "w" ? ". " : "..."}{san}</b>
            <span>{from === to ? `${from}%` : <>{from}% to <b>{to}%</b></>}</span>
          </span>
          {mistake && <span className="type">{mistakeName[mistake]}</span>}
          {!isBest && (
            <span className="lines">
              <span>Better <i><LineText sans={sanLine(before, best.pv, BEST_LENGTH)} ply={ply} first="w" strong /></i></span>
              <span>Yours <i><LineText sans={sanLine(before, played.pv, BEST_LENGTH + 1)} ply={ply} first="w" strong /></i></span>
            </span>
          )}
          <small>{[`Against ${them}`, describeDate(headers), results && describeResult(headers)].filter(Boolean).join(", ")}</small>
        </span>
      </button>
    );
  },
  (a, b) => a.fact === b.fact && a.game.headers === b.game.headers,
);
