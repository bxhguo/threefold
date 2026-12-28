import { Chess } from "chess.js";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { gradeFor } from "../analysis/analyze.ts";
import { PRACTICE } from "../analysis/constants.ts";
import type { Game } from "../analysis/game.ts";
import { loadGame } from "../analysis/loadGame.ts";
import { describeDate, type Kind, kindName } from "../analysis/pgnFile.ts";
import { explain, sanLine } from "../analysis/reasons.ts";
import { winChance } from "../analysis/winChance.ts";
import type { Engine } from "../engine/engine.ts";
import { startEngine } from "../engine/worker.ts";
import { library } from "../library/index.ts";
import { type LibraryState, type MyGame, needsPuzzles, needsReview } from "../library/library.ts";
import { CLOCKS, MISTAKES, type MistakeGroup, PHASES } from "../patterns/facts.ts";
import { judge } from "../practice/puzzles.ts";
import { listPuzzles, matches, type Pattern, type Puzzle, queueOf, type Standing, standingOf } from "../practice/queue.ts";
import { type Progress, startOfDay } from "../practice/schedule.ts";
import { Mark } from "./art.tsx";
import { Board } from "./Board.tsx";
import { byKind, KindTabs } from "./MyGames.tsx";
import { LineText } from "./Panel.tsx";
import { useFacts } from "./usePatterns.ts";
import { useSlowDownload } from "./useSlowDownload.ts";
import { colour, count, moveNumber, patternName } from "./words.ts";

type Attempt =
  | { stage: "solve" }
  | { stage: "checking"; move: string }
  /** Without a loss and line when the engine couldn't say more. */
  | { stage: "wrong"; move: string; loss?: number; line?: string[] }
  | { stage: "solved"; move: string }
  | { stage: "shown" };

/** Where practice is, kept with the screen so coming back from a game finds the same puzzle. */
export interface Session {
  pattern: Pattern | null;
  /** The key of the puzzle on the board. */
  at: string | null;
  attempt: Attempt;
}
export const newSession = (pattern: Pattern | null): Session => ({ pattern, at: null, attempt: { stage: "solve" } });

/** Half-moves shown from each engine line. */
const LINE_LENGTH = 5;
const TIMES = ["", "once", "twice", "three times"];

interface Props {
  state: LibraryState;
  kind: Kind | null;
  setKind: (kind: Kind) => void;
  session: Session;
  /** Opens a game with this many half-moves played. Returns what is wrong with it, or null if it opened. */
  open: (pgn: string, start: number) => string | null;
}

/** My own mistakes as puzzles, one at a time. */
export function Practice({ state, kind, setKind, session, open }: Props) {
  const [{ pattern, at, attempt }, setSession] = useState(() =>
    // Leaving the page stops the engine, so an answer that was still being checked is asked for again.
    session.attempt.stage === "checking" ? Object.assign(session, { attempt: { stage: "solve" } }) : session);
  const [problem, setProblem] = useState<string | null>(null);
  const check = useChecks();
  const now = useNow();
  const change = (next: Partial<Session>) => setSession({ ...Object.assign(session, next) });

  const { kinds, shown } = useMemo(() => byKind(state.games, kind), [state.games, kind]);
  const games = useMemo(() => (shown?.games ?? []).filter(({ saved }) => saved.puzzles?.found.length), [shown]);
  const byId = useMemo(() => new Map(games.map((game) => [game.saved.id, game])), [games]);
  const { facts, complete, done, total } = useFacts(games);
  const puzzles = useMemo(
    () => listPuzzles(facts.map((facts) => {
      const { puzzles, practice, endedAt } = byId.get(facts.id)!.saved;
      return { facts, found: puzzles!.found, practice, endedAt };
    })),
    [facts, byId],
  );

  const chosen = puzzles.filter((puzzle) => matches(puzzle, pattern));
  const queue = queueOf(chosen, now());
  const puzzle = chosen.find(({ key }) => key === at);
  // The puzzle on the board stays there while more are found, or while the queue changes order.
  const first = complete && !puzzle ? queue[0]?.key : undefined;
  useEffect(() => {
    if (first) change({ at: first, attempt: { stage: "solve" } });
  }, [first]);

  if (!shown) return <main className="enter" />;
  const next = () => {
    setProblem(null);
    change({ at: (queue.find(({ key }) => key !== at) ?? queue[0])?.key ?? null, attempt: { stage: "solve" } });
  };
  const standing = standingOf(chosen, now());
  const name = kindName[shown.id].toLowerCase();
  const game = puzzle && byId.get(puzzle.fact.gameId);

  return (
    <main className={`enter practice${game ? " solving" : ""}`}>
      <div className="pick">
        <h1>Practice</h1>
        <div className="choose"><KindTabs kinds={kinds} shown={shown.id} setKind={setKind} /></div>
        <Filter puzzles={puzzles} pattern={pattern} set={(pattern) => change({ pattern, at: null })} />
        {chosen.length > 0 && (
          <p className="standing">
            <b>{standing.due}</b> to do now
            {standing.later > 0 && <>, <b>{standing.later}</b> coming back later</>}
            {standing.retired > 0 && <>, <b>{standing.retired}</b> solved for good</>}.
          </p>
        )}
        <Looking state={state} games={shown.games} />
        {game && <p className="standing"><small>A puzzle you solve comes back after {PRACTICE.days.slice(0, -1).join(", ")} and {PRACTICE.days.at(-1)} days, then retires. A wrong answer sends it back to the start.</small></p>}
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>
      {puzzle && game ? (
        <Solver
          key={puzzle.key}
          puzzle={puzzle}
          game={game}
          attempt={attempt}
          // An answer can finish being checked after I've moved on to another puzzle.
          setAttempt={(attempt) => session.at === puzzle.key && change({ attempt })}
          check={check}
          now={now()}
          answered={(right) => void library.practise(puzzle.fact.gameId, puzzle.ply, right).catch(() => setProblem("This browser couldn't save that answer."))}
          next={next}
          more={queue.length > 0}
          open={() => setProblem(open(game.saved.pgn, puzzle.ply + 1))}
        />
      ) : !complete ? (
        <div className="box work"><div>
          <p>Reading your {name} games, {done} of {total}.</p>
          <progress max={total} value={done} aria-label="Games read" />
        </div></div>
      ) : first ? null : (
        <Nothing standing={chosen.length ? standing : null} pattern={pattern} name={name} now={now()} everything={() => change({ pattern: null, at: null })} />
      )}
    </main>
  );
}

/** The time, looked at again when the page comes back into view, so puzzles turn up on a page left open overnight. */
function useNow(): () => number {
  const [, look] = useState(0);
  useEffect(() => {
    const onShow = () => look((n) => n + 1);
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);
  return () => Date.now();
}

type Check = (...args: [game: Game, puzzle: Puzzle, move: string]) => ReturnType<typeof judge>;

/** Checks answers with an engine that starts with the page, so the first answer doesn't have to wait for it. */
function useChecks(): Check {
  const engine = useRef<Promise<Engine> | null>(null);
  const start = useCallback(() => (engine.current ??= startEngine()), []);
  const stop = useCallback(() => {
    engine.current?.then((engine) => engine.close(), () => {});
    engine.current = null;
  }, []);
  useEffect(() => {
    start().catch(() => {});
    return stop;
  }, [start, stop]);
  return useCallback(async (game, puzzle, move) => {
    try {
      return await judge(game, puzzle, move, await start());
    } catch (error) {
      stop();
      throw error;
    }
  }, [start, stop]);
}

const mistakePatterns = (Object.keys(MISTAKES) as MistakeGroup[]).flatMap((group): Pattern[] => [
  { by: "group", group },
  ...(MISTAKES[group].length > 1 ? MISTAKES[group].map((mistake): Pattern => ({ by: "mistake", mistake })) : []),
]);

function Filter({ puzzles, pattern, set }: { puzzles: Puzzle[]; pattern: Pattern | null; set: (pattern: Pattern | null) => void }) {
  const size = (pattern: Pattern) => puzzles.filter((puzzle) => matches(puzzle, pattern)).length;
  const openings = new Map(puzzles.flatMap(({ family, fact: { side } }) => (family ? [[`${side} ${family}`, { by: "opening", side, family } as Pattern]] : [])));
  const groups: [string, Pattern[]][] = [
    ["Kinds of mistake", mistakePatterns],
    ["Winning positions", [{ by: "slip" }]],
    ["Game phase", PHASES.map((phase) => ({ by: "phase", phase }))],
    ["Time on your clock", CLOCKS.map((clock) => ({ by: "clock", clock }))],
    ["Openings", [...openings.values()].sort((a, b) => size(b) - size(a) || patternName(a).localeCompare(patternName(b)))],
  ];
  const value = JSON.stringify(pattern);
  const listed = groups.map(([label, patterns]) => ({ label, patterns: patterns.filter((pattern) => size(pattern)) })).filter(({ patterns }) => patterns.length);
  const missing = pattern && !listed.some(({ patterns }) => patterns.some((other) => JSON.stringify(other) === value));
  return (
    <div className="filter">
      <label htmlFor="pattern">Practise</label>
      <select id="pattern" value={value} onChange={(event) => set(JSON.parse(event.target.value) as Pattern | null)}>
        <option value="null">All your mistakes ({puzzles.length})</option>
        {missing && <option value={value}>{patternName(pattern)} (0)</option>}
        {listed.map(({ label, patterns }) => (
          <optgroup key={label} label={label}>
            {patterns.map((pattern) => (
              <option key={JSON.stringify(pattern)} value={JSON.stringify(pattern)}>
                {pattern.by === "mistake" && "\u2003"}{patternName(pattern)} ({size(pattern)})
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** Says when the background work hasn't got to every game yet. */
function Looking({ state, games }: { state: LibraryState; games: MyGame[] }) {
  const waiting = games.filter((game) => needsReview(game.saved) || needsPuzzles(game)).length;
  const failed = games.filter(({ saved }) => saved.puzzles?.problem).length;
  const failures = failed > 0 && <p className="standing">{count(failed, "game")} couldn't be checked for puzzles.</p>;
  if (!waiting) return failures;
  if (state.problem) {
    return <>{failures}<p className="standing">Looking for more puzzles has stopped. {state.problem} <button className="link" onClick={() => library.retryReviews()}>Try again</button></p></>;
  }
  if (state.paused) {
    return <>{failures}<p className="standing">Looking for puzzles in {count(waiting, "game")} is paused. <button className="link" onClick={() => void library.setPaused(false)}>Resume</button></p></>;
  }
  return <>{failures}<p className="standing">Still looking for puzzles in {count(waiting, "game")}.</p></>;
}

/** What to show with no puzzle on the board. Without a standing, there are no puzzles of this kind at all. */
function Nothing({ standing, pattern, name, now, everything }: { standing: Standing | null; pattern: Pattern | null; name: string; now: number; everything: () => void }) {
  return (
    <div className="box">
      {standing ? (
        <>
          <h2>All done for now</h2>
          <p>
            {standing.next
              ? `${count(standing.next.count, "puzzle")} ${standing.next.count === 1 ? "comes" : "come"} back ${dayName(standing.next.at, now)}.`
              : "You've solved every one of these for good."}
          </p>
        </>
      ) : (
        <>
          <h2>No puzzles here yet</h2>
          <p>A mistake only makes a puzzle when one move was clearly better than all the others. None of your {name} mistakes {pattern ? "of this kind " : ""}do so far.</p>
        </>
      )}
      {pattern && <div className="row"><button className="btn main" onClick={everything}>Practise all your mistakes</button></div>}
    </div>
  );
}

/** "tomorrow" or "in 3 days". */
function dayName(at: number, now: number): string {
  const days = Math.round((at - startOfDay(now)) / 86_400_000);
  return days <= 1 ? "tomorrow" : `in ${days} days`;
}

interface SolverProps {
  puzzle: Puzzle;
  game: MyGame;
  attempt: Attempt;
  setAttempt: (attempt: Attempt) => void;
  check: Check;
  now: number;
  answered: (right: boolean) => void;
  next: () => void;
  /** Whether anything is left to do after this one. */
  more: boolean;
  open: () => void;
}

function Solver({ puzzle, game: { saved, headers }, attempt, setAttempt, check, now, answered, next, more, open }: SolverProps) {
  const { fact, best, ply, progress } = puzzle;
  const { side, before, uci: mine } = fact;
  const right = best.pv[0]!;
  // It was read from the same PGN before, so this can't fail.
  const game = useMemo(() => (loadGame(saved.pgn) as { game: Game }).game, [saved.pgn]);
  const { stage } = attempt;
  const downloading = useSlowDownload();

  const solve = (move: string) => {
    answered(true);
    setAttempt({ stage: "solved", move });
  };
  const answer = async (move: string) => {
    if (move === right) return solve(move);
    let result: { loss?: number; line?: string[] } = { loss: fact.loss, line: fact.played.pv };
    if (move !== mine) {
      setAttempt({ stage: "checking", move });
      // Without the engine the answer is still wrong, because every other move was at least 10 worse when the puzzle was made.
      result = await check(game, puzzle, move).then(({ loss, line }) => ({ loss, line: line.pv }), () => ({}));
      if (result.loss !== undefined && result.loss < PRACTICE.maxLoss) return solve(move);
    }
    answered(false);
    setAttempt({ stage: "wrong", move, ...result });
  };

  const move = "move" in attempt ? attempt.move : null;
  const fen = useMemo(() => {
    if (!move) return before;
    const chess = new Chess(before);
    chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
    return chess.fen();
  }, [before, move]);
  const previous = game.moves[ply - 1];
  const reasons = useMemo(() => explain(game.moves[ply]!, { loss: fact.loss, best, played: fact.played }, "your"), [game, ply, fact, best]);
  const loss = attempt.stage === "wrong" ? attempt.loss : undefined;

  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // So Enter carries on.
    if (stage === "solved" || stage === "shown" || stage === "wrong") go.current?.focus({ preventScroll: true });
  }, [stage]);

  const number = moveNumber(ply, game.first);
  const named = (move: string) => `${number}${number.endsWith("...") ? "" : " "}${sanLine(before, [move], 1)[0]}`;
  const line = (moves: string[]) => <LineText sans={sanLine(before, moves, LINE_LENGTH)} ply={ply} first={game.first} strong />;

  return (
    <>
      <Board
        fen={fen}
        bottom={side}
        last={move ?? (previous && previous.from + previous.to)}
        mark={stage === "solved" ? "best" : loss === undefined ? undefined : gradeFor(loss, false)}
        better={stage === "shown" ? right : undefined}
        play={stage === "solve" ? (move) => void answer(move) : undefined}
      />
      <section className="sheet">
        <div className={`card${stage === "wrong" ? " bad" : ""}`} aria-live="polite">
          {(stage === "solve" || stage === "checking") && (
            <>
              <h2><i className={`side ${side}`} /> {colour[side]} to move</h2>
              <p>{move ? `Checking ${named(move)}. ${downloading ?? ""}` : "Find the best move."}</p>
              {progress && !move && <small>{progress.solved ? `You've solved this one ${TIMES[progress.solved]}.` : "You got this one wrong last time."}</small>}
              <div className="row"><button className="btn" disabled={!!move} onClick={() => { answered(false); setAttempt({ stage: "shown" }); }}>Show the answer</button></div>
            </>
          )}
          {attempt.stage === "wrong" && (
            <>
              <h2>{loss !== undefined && <Mark id={gradeFor(loss, false)} />}{named(attempt.move)} <span>isn't the best move</span></h2>
              {attempt.move === mine
                ? <p>That's what you played in the game. Your win chance went from {drop(fact.winBefore, fact.loss)}.</p>
                : loss !== undefined && <p>Your win chance would go from {drop(winChance(best.cp), loss)}.</p>}
              {attempt.line && attempt.line.length > 1 && <dl><dt>What follows</dt><dd>{line(attempt.line)}</dd></dl>}
              <div className="row">
                <button ref={go} className="btn main" onClick={() => setAttempt({ stage: "solve" })}>Try again</button>
                <button className="btn" onClick={() => setAttempt({ stage: "shown" })}>Show the answer</button>
              </div>
            </>
          )}
          {(attempt.stage === "solved" || attempt.stage === "shown") && (
            <>
              <h2>
                <Mark id="best" named={false} />
                {attempt.stage === "shown" ? <><span>The best move was</span> {named(right)}</>
                  : attempt.move === right ? <>{named(right)} <span>is the best move</span></>
                  : <>{named(attempt.move)} <span>is just as good</span></>}
              </h2>
              <p>
                In the game you played <b>{named(mine)}</b>, and your win chance went from {drop(fact.winBefore, fact.loss)}.{" "}
                {reasons.problem}
              </p>
              <dl><dt>Best</dt><dd className="better">{line(best.pv)}</dd><dt>Why</dt><dd className="why">{reasons.why}</dd><dt>Yours</dt><dd>{line(fact.played.pv)}</dd></dl>
              <small>
                {[`Against ${(side === "w" ? headers.Black : headers.White) || "Unknown"}`, describeDate(headers)].filter(Boolean).join(", ")}.{" "}
                {attempt.stage === "shown" ? "This one goes back to the start." : <ComesBack progress={progress} now={now} />}
              </small>
              <div className="row">
                <button ref={go} className="btn main" onClick={next}>{more ? "Next puzzle" : "Finish"}</button>
                <button className="btn" onClick={open}>Open the game</button>
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}

const drop = (from: number, loss: number): ReactNode => <><b>{Math.round(from)}%</b> to <b>{Math.round(from - loss)}%</b></>;

function ComesBack({ progress, now }: { progress: Progress | undefined; now: number }): ReactNode {
  // Empty for the moment it takes to save.
  if (!progress?.solved) return null;
  if (progress.due === null) return `Solved ${progress.solved} times in a row, so it won't come back.`;
  return `It comes back ${dayName(progress.due, now)}.`;
}
