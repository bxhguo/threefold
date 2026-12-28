import type { Color } from "chess.js";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type GameReview, isError } from "../analysis/analyze.ts";
import type { Game } from "../analysis/game.ts";
import { startingClock } from "../analysis/pgnFile.ts";
import { Board, EvalBar } from "./Board.tsx";
import { Graph, MoveCard, MoveList, Summary } from "./Panel.tsx";
import { useReview } from "./useReview.ts";
import { formatClock, markOf } from "./words.ts";

const LOW_CLOCK = 30;

function Player({ game, color, ply, notMe }: { game: Game; color: Color; ply: number; notMe?: () => void }) {
  const { headers, moves, clocks } = game;
  let clock = startingClock(headers.TimeControl);
  for (let i = 0; i < ply; i++) if (moves[i]!.color === color) clock = clocks[i] ?? clock;
  const elo = color === "w" ? headers.WhiteElo : headers.BlackElo;
  const timed = clocks.some((c) => c !== null);
  return (
    <div className="player">
      <i className={`side ${color}`} />
      <span className="who">{(color === "w" ? headers.White : headers.Black) || (color === "w" ? "White" : "Black")}</span>
      {elo && /^\d+$/.test(elo) && <small>{elo}</small>}
      {notMe && <button className="link" onClick={notMe}>Not you?</button>}
      {timed && clock !== null && <time className={clock < LOW_CLOCK ? "low" : undefined}>{formatClock(clock)}</time>}
    </div>
  );
}

const Icon = ({ label, d, far, ...rest }: { label: string; d: string; far?: boolean; disabled?: boolean; onClick: () => void }) => (
  <button className={`ic${far ? " far" : ""}`} aria-label={label} title={label} {...rest}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
  </button>
);

interface Props {
  game: Game;
  pgn: string;
  /** The side I played, or null to review the game without taking one. */
  side: Color | null;
  /** Whether I picked the side by hand, so it could be the wrong one. */
  picked: boolean;
  /** Asks which side I played again. */
  changeSide: () => void;
  /** Half-moves already played when the page opens. */
  start?: number;
  /** A finished review to show, for an example that isn't saved. */
  example?: GameReview;
}

export function Review({ game, pgn, side, picked, changeSide, start = 0, example }: Props) {
  const { retry, ...state } = useReview(game, pgn, side, example);
  const { review } = state;
  const [ply, setPly] = useState(start);
  const [bottom, setBottom] = useState<Color>(side ?? "w");
  const total = game.moves.length;
  const go = useCallback((to: number) => setPly(Math.max(0, Math.min(total, to))), [total]);

  /** Moves through the game and, on a phone scrolled down to the lists, brings the board back into view. */
  const board = useRef<HTMLDivElement>(null);
  const step = useCallback(
    (to: number) => {
      go(to);
      const { top, height } = board.current!.getBoundingClientRect();
      if (top < -height / 4) scrollTo(0, 0);
    },
    [go],
  );

  /** Positions right after each of my mistakes, or everyone's when I took no side. */
  const errors = useMemo(
    () => (review?.moves ?? []).filter((m) => isError(m) && (!side || m.color === side)).map((m) => m.ply + 1),
    [review, side],
  );
  const next = errors.find((p) => p > ply);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || (event.target as HTMLElement).closest("input, textarea")) return;
      const to = { ArrowLeft: ply - 1, ArrowRight: ply + 1, Home: 0, End: total }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      step(to);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [step, ply, total]);

  const move = game.moves[ply - 1];
  const judged = review?.moves[ply - 1];
  const top: Color = bottom === "w" ? "b" : "w";
  const shared = { game, review, side, ply, go };
  const player = (color: Color) => <Player game={game} color={color} ply={ply} notMe={picked && color === side ? changeSide : undefined} />;

  let nextLabel: ReactNode = "Next mistake";
  if (review && !errors.length) nextLabel = "No mistakes";
  else if (review && !next) nextLabel = "First mistake again";
  else if (next) nextLabel = <>Next mistake <span>{errors.indexOf(next) + 1} of {errors.length}</span></>;

  return (
    <main className="review">
      <h1 className="visually-hidden">{game.headers.White || "White"} vs {game.headers.Black || "Black"}</h1>
      <section>
        {player(top)}
        <div className="play" ref={board}>
          <EvalBar white={review ? review.whiteWin[ply]! : null} bottom={bottom} />
          <Board
            fen={move?.after ?? game.moves[0]!.before}
            bottom={bottom}
            last={move && move.from + move.to}
            mark={judged && markOf(judged)}
            better={judged && judged.grade !== "best" ? judged.best.pv[0] : undefined}
          />
        </div>
        {player(bottom)}
        <div className="controls">
          <Icon far label="Start" d="M6 5v14M18 5l-8 7 8 7" disabled={ply === 0} onClick={() => step(0)} />
          <Icon label="Previous move" d="M15 5l-8 7 8 7" disabled={ply === 0} onClick={() => step(ply - 1)} />
          <Icon label="Next move" d="M9 5l8 7-8 7" disabled={ply === total} onClick={() => step(ply + 1)} />
          <Icon far label="End" d="M18 5v14M6 5l8 7-8 7" disabled={ply === total} onClick={() => step(total)} />
          <Icon label="Flip the board" d="M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4" onClick={() => setBottom(top)} />
          <button className="btn main" disabled={!errors.length} onClick={() => step(next ?? errors[0]!)}>{nextLabel}</button>
        </div>
      </section>
      <section className="sheet">
        <MoveCard {...shared} errors={errors} state={state} retry={retry} />
        <Graph {...shared} errors={errors} />
        <div className="lower">
          <MoveList {...shared} go={step} />
          <Summary game={game} review={review} side={side} state={state} retry={retry} />
        </div>
      </section>
    </main>
  );
}
