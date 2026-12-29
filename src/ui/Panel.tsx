import type { Color } from "chess.js";
import { type MouseEvent, useEffect, useMemo, useRef } from "react";
import { adjustForRating } from "../analysis/accuracy.ts";
import { type GameReview, isError, isTurningPoint, type MoveReview } from "../analysis/analyze.ts";
import type { Game } from "../analysis/game.ts";
import { REASONS } from "../analysis/constants.ts";
import { turnedGame } from "../analysis/labels.ts";
import { explain, sanLine } from "../analysis/reasons.ts";
import { Mark, markIds, markName } from "./art.tsx";
import type { ReviewState } from "./useReview.ts";
import { useSlowDownload } from "./useSlowDownload.ts";
import { markOf, moveNumber, verdict } from "./words.ts";

/** Half-moves shown from each engine line. */
const LINE_LENGTH = 5;

interface Shared {
  game: Game;
  review: GameReview | null;
  side: Color | null;
  /** Half-moves played so far. */
  ply: number;
  go: (ply: number) => void;
}

export function Graph({ game, review, ply, go }: Shared) {
  const total = game.moves.length;
  const jump = (event: MouseEvent<HTMLDivElement>) => {
    const flag = (event.target as Element).closest<HTMLElement>("[data-ply]");
    const box = event.currentTarget.getBoundingClientRect();
    go(flag ? Number(flag.dataset.ply) : Math.round(((event.clientX - box.left) / box.width) * total));
  };
  const points = (review?.whiteWin ?? [50, 50]).map((white, i, all) => `${(i / (all.length - 1)) * 1000} ${100 - white}`);
  return (
    <div className="graph" title="Who is winning. Click to jump to a move">
      <span className="cap b">Black</span>
      <span className="cap w">White</span>
      <div className="plot" onClick={jump}>
        <svg className="area" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="white" d={`M0 100L${points.join("L")}L1000 100z`} />
          <path d="M0 50H1000" className="even" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
        </svg>
        <i className="cur" style={{ left: `${(ply / total) * 100}%` }} />
        {review?.moves.filter(isTurningPoint).map((move) => {
          const p = move.ply + 1;
          const number = moveNumber(move.ply, game.first);
          return (
            <span
              key={p}
              className={p === ply ? "dot now" : "dot"}
              data-ply={p}
              title={`${number}${number.endsWith("...") ? "" : " "}${move.san} ${verdict[markOf(move)]}`}
              // White's sit below the line and Black's above it, so a slip and its punishment don't cover each other.
              style={{ left: `min(${(p / total) * 100}%, 100% - 10px)`, top: `clamp(10px, ${100 - review.whiteWin[p]!}% ${move.color === "w" ? "+" : "-"} 8px, 100% - 10px)` }}
            >
              <Mark id={markOf(move)} />
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function LineText({ sans, ply, first, strong }: { sans: string[]; ply: number; first: Color; strong?: boolean }) {
  return sans.map((san, i) => {
    const number = moveNumber(ply + i, first);
    return (
      <span key={i}>
        {number.endsWith("...") ? i === 0 && number : `${number} `}
        {i === 0 && strong ? <b>{san}</b> : san}{" "}
      </span>
    );
  });
}

export function MoveCard({ game, review, side, ply, state, retry, errors }: Shared & { state: ReviewState; retry: () => void; errors: number[] }) {
  const move = game.moves[ply - 1];
  const judged = review?.moves[ply - 1];
  const downloading = useSlowDownload();

  if (state.stage === "failed" && !review) {
    return (
      <div className="card">
        <h2>The engine stopped</h2>
        <p>{state.problem}</p>
        <button className="btn" onClick={retry}>Try again</button>
      </div>
    );
  }
  if (!review) {
    return (
      <div className="card">
        {state.stage !== "reading" && (
          <>
            <h2>{move ? `${moveNumber(ply - 1, game.first)} ${move.san}`.replace("... ", "...") : "Reading the game"}</h2>
            <div className="working">
              {downloading ?? `Taking a quick look, move ${state.done} of ${game.moves.length}.`}
              <progress max={game.moves.length} value={state.done} />
            </div>
          </>
        )}
      </div>
    );
  }
  if (!move || !judged) {
    return (
      <div className="card" aria-live="polite">
        <h2>Start of the game</h2>
        <p>{errors.length ? "Step through the moves, or jump to the first mistake." : "Step through the moves. There are no mistakes to jump to."}</p>
      </div>
    );
  }
  return <Verdict game={game} review={review} judged={judged} side={side} />;
}

function Verdict({ game, review, judged, side }: { game: Game; review: GameReview; judged: MoveReview; side: Color | null }) {
  const { ply, color } = judged;
  const move = game.moves[ply]!;
  const mark = markOf(judged);
  const mine = color === side;
  const player = (color === "w" ? game.headers.White : game.headers.Black) || (color === "w" ? "White" : "Black");
  const whose = mine ? "your" : side ? "their" : "the";
  const isBest = judged.grade === "best";
  // Kept, because the page draws again for every move the deeper check gets through.
  const reasons = useMemo(() => (isBest ? null : explain(move, judged, whose)), [move, judged, whose, isBest]);
  const turned = turnedGame(review.moves, ply);
  const [before, after] = [Math.round(judged.winBefore), Math.round(judged.winAfter)];
  const number = moveNumber(ply, game.first);
  const reply = sanLine(move.before, judged.played.pv, LINE_LENGTH).slice(1);

  return (
    <div className={`card${mine && isError(judged) ? " bad" : ""}`} aria-live="polite">
      <h2>
        <Mark id={mark} named={false} />
        {number}{number.endsWith("...") ? "" : " "}{judged.san} <span>{verdict[mark]}</span>
        <span className="chance">
          {mine ? "Your" : `${player}'s`} win chance <b>{before}%</b>
          {after !== before && <> to <b>{after}%</b></>}
        </span>
      </h2>
      {mark === "miss" && (
        <p>
          {mine ? "Your opponent" : side ? "You" : "The other side"} had just slipped, and this gave the chance back. It counts as a {judged.grade}.
        </p>
      )}
      {mark === "book" && review.opening.name && <p>{review.opening.name}</p>}
      {mark === "great" && (
        <p>
          {turned
            ? `${mine ? "Your opponent" : side ? "You" : "The other side"} had just slipped, and this takes full advantage: ${mine ? "your" : "their"} win chance is ${after}%, up from ${Math.round(turned.from)}% before the slip.`
            : "The only good move: anything else would have been a mistake."}
        </p>
      )}
      {reasons?.problem && <p>{reasons.problem}</p>}
      {reasons && (
        <dl>
          <dt>Best</dt>
          <dd className="better"><LineText sans={sanLine(move.before, judged.best.pv, LINE_LENGTH)} ply={ply} first={game.first} strong /></dd>
          <dt>Why</dt>
          <dd className="why">{reasons.why}</dd>
          {reply.length > 0 && judged.loss >= REASONS.minLoss && (
            <>
              <dt>After {judged.san}</dt>
              <dd><LineText sans={reply} ply={ply + 1} first={game.first} /></dd>
            </>
          )}
        </dl>
      )}
    </div>
  );
}

export function MoveList({ game, review, side, ply, go }: Shared) {
  const box = useRef<HTMLDivElement>(null);
  const offset = game.first === "w" ? 0 : 1;
  const rows = Math.ceil((game.moves.length + offset) / 2);

  // Keeps the current move in view, but only inside the list's own scroll area.
  useEffect(() => {
    const list = box.current;
    const row = list?.querySelector<HTMLElement>("[aria-current=true]")?.parentElement;
    if (!list || list.scrollHeight <= list.clientHeight + 4) return;
    const top = row ? row.offsetTop - list.offsetTop : 0;
    if (top < list.scrollTop + 31 || top > list.scrollTop + list.clientHeight - 62) list.scrollTop = top - list.clientHeight / 2;
  }, [ply]);

  const cell = (index: number) => {
    const move = game.moves[index];
    if (!move) return <span key={index} />;
    const judged = review?.moves[index];
    return (
      <button
        key={index}
        className={judged && judged.color === side && isError(judged) ? "mine" : undefined}
        aria-current={index + 1 === ply}
        onClick={() => go(index + 1)}
      >
        {judged && <Mark id={markOf(judged)} />}
        {move.san}
      </button>
    );
  };
  return (
    <div className="moves" ref={box}>
      <ol>
        {Array.from({ length: rows }, (_, row) => (
          <li key={row}>
            <i>{row + 1}</i>
            {cell(row * 2 - offset)}
            {cell(row * 2 + 1 - offset)}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Summary({ game, review, side, state, retry }: Omit<Shared, "ply" | "go"> & { state: ReviewState; retry: () => void }) {
  const downloading = useSlowDownload();
  const total = game.moves.length;
  const players: Color[] = side === "b" ? ["b", "w"] : ["w", "b"];
  const estimate = state.stage !== "done";
  const accuracy = (color: Color) => {
    const saved = review?.accuracy[color === "w" ? "white" : "black"];
    if (saved === null || saved === undefined) return "–";
    const score = adjustForRating(saved, color === "w" ? game.headers.WhiteElo : game.headers.BlackElo);
    return estimate ? `~${Math.round(score)}` : score.toFixed(1);
  };
  const name = (color: Color) => (color === "w" ? game.headers.White : game.headers.Black) || (color === "w" ? "White" : "Black");
  const count = (color: Color, id: string) => review?.moves.filter((m) => m.color === color && markOf(m) === id).length ?? 0;

  return (
    <div className="sum">
      <div className="acc">
        {players.map((color) => (
          <div key={color}>
            <b>{accuracy(color)}</b>
            {color === side ? "Your accuracy" : side ? name(color) : `${name(color)}, accuracy`}
          </div>
        ))}
      </div>
      <div className="state">
        {review && state.stage === "full" && (
          <>
            Estimate from a quick look. {downloading ?? `Checking deeper, move ${state.done} of ${total}.`}
            <progress max={total} value={state.done} />
          </>
        )}
        {review && state.stage === "failed" && <>Estimate from a quick look. The deeper check stopped. {state.problem} <button className="link" onClick={retry}>Try again</button></>}
      </div>
      {review && (
        <table>
          <thead>
            <tr>
              <th>Moves</th>
              {players.map((color) => <th key={color}>{side ? (color === side ? "You" : "Them") : color === "w" ? "White" : "Black"}</th>)}
            </tr>
          </thead>
          <tbody>
            {markIds.map((id) => (
              <tr key={id}>
                <th><Mark id={id} named={false} />{markName(id)}</th>
                {players.map((color) => {
                  const n = count(color, id);
                  return <td key={color} className={n ? undefined : "zero"}>{n}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
