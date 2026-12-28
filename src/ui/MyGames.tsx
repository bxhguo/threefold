import { type ChangeEvent, memo, useMemo, useRef, useState } from "react";
import { adjustForRating } from "../analysis/accuracy.ts";
import { DEPTH } from "../analysis/constants.ts";
import { describeClock, describeDate, describeMonth, describeOpening, type Kind, KINDS, kindName, outcomeFor } from "../analysis/pgnFile.ts";
import { library } from "../library/index.ts";
import { type ImportState, type LibraryState, type MyGame, monthsLeft, needsPuzzles, needsReview } from "../library/library.ts";
import { hasResult, type SavedGame } from "../library/saved.ts";
import { useSlowDownload } from "./useSlowDownload.ts";
import { count } from "./words.ts";

interface Props extends NoteProps {
  state: LibraryState;
  /** The time control being shown, or null for the one with the most games. */
  kind: Kind | null;
  setKind: (kind: Kind) => void;
  /** Opens a game. Returns what is wrong with it, or null if it opened. */
  open: (game: SavedGame) => string | null;
  showPatterns: () => void;
  practise: () => void;
}

interface KindGames {
  id: Kind;
  games: MyGame[];
}

/** Bullet, blitz, rapid and daily are never mixed, because they are played so differently. */
export function byKind(games: MyGame[], wanted: Kind | null): { kinds: KindGames[]; shown: KindGames | undefined } {
  const kinds = KINDS.map((id) => ({ id, games: games.filter(({ saved }) => saved.kind === id) })).filter(({ games }) => games.length);
  return { kinds, shown: kinds.find(({ id }) => id === wanted) ?? [...kinds].sort((a, b) => b.games.length - a.games.length)[0] };
}

export const KindTabs = ({ kinds, shown, setKind }: { kinds: KindGames[]; shown: Kind; setKind: (kind: Kind) => void }) => (
  <div className="kinds" role="group" aria-label="Time control">
    {kinds.map(({ id, games }) => (
      <button key={id} aria-pressed={id === shown} onClick={() => setKind(id)}>{kindName[id]} <small>{games.length}</small></button>
    ))}
  </div>
);

export function MyGames({ state, note, setNote, kind, setKind, open, showPatterns, practise }: Props) {
  const [problem, setProblem] = useState<string | null>(null);
  const { kinds, shown } = byKind(state.games, kind);

  return (
    <main className="enter mine">
      <h1>My games</h1>
      {state.unsaved && <Unsaved />}
      {state.importing && <Importing {...state.importing} />}
      <Reviewing state={state} />
      {problem && <p className="problem" role="alert">{problem}</p>}
      {shown && (
        <div className="cols">
          <KindTabs kinds={kinds} shown={shown.id} setKind={setKind} />
          <div className="ways">
            <div className="tiles">
              <Tile main name={`${kindName[shown.id]} patterns`} about="What costs you the most" go={showPatterns} />
              <Tile name="Practice" about="Puzzles from your mistakes" go={practise} />
            </div>
            <Backup note={note} setNote={setNote} />
          </div>
          <div className="lists"><GameList games={shown.games} active={state.active} open={(saved) => setProblem(open(saved))} /></div>
        </div>
      )}
      {!shown && <Backup note={note} setNote={setNote} />}
    </main>
  );
}

const Tile = ({ name, about, main, go }: { name: string; about: string; main?: boolean; go: () => void }) => (
  <button className={`tile${main ? " main" : ""}`} onClick={go}>
    <b>{name}</b>
    <span>{about}</span>
    <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 9h12M10 4l5 5-5 5" /></svg>
  </button>
);

export const Unsaved = () => (
  <p className="problem" role="alert">
    This browser isn't letting Threefold save anything, so your games will be gone when you close this page. A private window can cause this.
  </p>
);

function Importing({ job, waiting, problem }: ImportState) {
  const done = job.total - monthsLeft(job);
  const month = job.months[0];
  if (problem) {
    return (
      <div className="box work">
        <p role="alert"><b>The import stopped.</b> {problem}</p>
        <div className="row">
          <button className="btn main" onClick={() => library.retryImport()}>Try again</button>
          <button className="btn" onClick={() => void library.endImport()}>Stop importing</button>
        </div>
      </div>
    );
  }
  if (!month) {
    const left = [
      job.variants && `${job.variants} that ${job.variants === 1 ? "isn't" : "aren't"} standard chess`,
      job.short && `${job.short} that ended before move 5`,
    ].filter(Boolean);
    return (
      <div className="box work">
        <p aria-live="polite">
          <b>{job.added ? `Added ${count(job.added, "game")}.` : "There was nothing new to add."}</b>{" "}
          {job.known > 0 && `${job.known} ${job.known === 1 ? "was" : "were"} here already. `}
          {left.length > 0 && `Left out ${left.join(" and ")}.`}
        </p>
        <button className="btn" onClick={() => void library.endImport()}>OK</button>
      </div>
    );
  }
  return (
    <div className="box work">
      <div>
        <p aria-live="polite">
          {waiting
            ? <><b>{waiting.why === "busy" ? "Chess.com asked us to slow down." : "Chess.com can't be reached."}</b> Trying again in {waiting.seconds} seconds.</>
            : <><b>Getting your games from chess.com.</b> {describeMonth(month)}, month {done + 1} of {job.total}.</>}
        </p>
        <progress max={job.total} value={done} aria-label="Months fetched" />
      </div>
      <button className="btn" onClick={() => void library.endImport()}>Stop</button>
    </div>
  );
}

function timeLeft(seconds: number): string {
  if (seconds < 50) return "Less than a minute left.";
  const minutes = Math.round(seconds / 60);
  return minutes < 90 ? `About ${count(minutes, "minute")} left.` : `About ${Math.round(minutes / 60)} hours left.`;
}

function Reviewing({ state }: { state: LibraryState }) {
  const { games, active, speed, paused, elsewhere, problem } = state;
  const downloading = useSlowDownload();
  const waiting = games.filter(({ saved }) => needsReview(saved));
  const failed = games.filter(({ saved }) => saved.problem).length;
  const total = games.length;
  if (!total) return null;
  const done = total - waiting.length - failed;
  const estimates = games.some(({ saved }) => hasResult(saved, DEPTH.quick) && !hasResult(saved, DEPTH.full)) && " A score with ~ is an estimate. Opening the game checks it in full.";
  const failures = failed > 0 && ` ${count(failed, "game")} couldn't be reviewed. Open ${failed === 1 ? "it" : "one"} to try again.`;
  if (!waiting.length) {
    const looking = paused || problem ? 0 : games.filter(needsPuzzles).length;
    return (
      <p>
        {failed ? <>{done} of {total} games are reviewed.{failures}</> : total === 1 ? "Your game is reviewed." : `All ${total} games are reviewed.`}
        {looking > 0 && ` Looking for puzzles in ${count(looking, "game")}.`}
        {estimates}
      </p>
    );
  }

  const plies = games.reduce((sum, { saved }) => sum + saved.plies, 0);
  const left = waiting.reduce((sum, { saved }) => sum + saved.plies - (active.get(saved.id) ?? 0), 0);
  const so = `${done} of ${total} done.`;
  return (
    <div className="box work">
      <div>
        <p aria-live="off">
          {problem ? <><b>Reviewing has stopped.</b> {problem}</>
            : paused ? <><b>Paused.</b> {so}</>
            : elsewhere ? <><b>Another Threefold tab is reviewing your games.</b> {so}</>
            : downloading ? <>{downloading} {so}</>
            : <><b>Reviewing your games.</b> {so} {speed && timeLeft(left / speed)}</>}
          {failures}
        </p>
        <progress max={plies} value={plies - left} aria-label="Games reviewed" />
        {!problem && !elsewhere && <small>{paused ? "Nothing is lost while it's paused." : "You can open any game now, or close Threefold and carry on later."}{estimates}</small>}
      </div>
      {problem
        ? <button className="btn" onClick={() => library.retryReviews()}>Try again</button>
        : <button className="btn" onClick={() => void library.setPaused(!paused)}>{paused ? "Resume" : "Pause"}</button>}
    </div>
  );
}

const monthOf = ({ headers }: MyGame) => (headers.Date ?? headers.UTCDate ?? "").match(/^\d{4}\.\d{2}/)?.[0] ?? "";

function GameList({ games, active, open }: { games: MyGame[]; active: LibraryState["active"]; open: (game: SavedGame) => void }) {
  const months = useMemo(() => {
    const groups = new Map<string, MyGame[]>();
    for (const game of games) groups.set(monthOf(game), [...(groups.get(monthOf(game)) ?? []), game]);
    return [...groups];
  }, [games]);
  const opener = useRef(open);
  opener.current = open;
  const [click] = useState(() => (game: SavedGame) => opener.current(game));

  return months.map(([month, games]) => (
    <section className="list" key={month}>
      <h2>{month ? describeMonth(month) : "No date"} <small>Your accuracy</small></h2>
      {games.map(({ saved, headers, side }) => (
        <Row key={saved.id} saved={saved} headers={headers} side={side} done={active.get(saved.id)} open={click} />
      ))}
    </section>
  ));
}

const Row = memo(function Row({ saved, headers, side, done, open }: MyGame & { done: number | undefined; open: (game: SavedGame) => void }) {
  const outcome = outcomeFor(side, headers);
  const [them, elo] = side === "w" ? [headers.Black, headers.BlackElo] : [headers.White, headers.WhiteElo];
  const about = [describeOpening(headers), `you were ${side === "w" ? "White" : "Black"}`].filter(Boolean).join(", ");
  return (
    <button onClick={() => open(saved)}>
      <span className={`res${outcome === "Won" ? " won" : outcome === "Draw" ? " draw" : ""}`}>{outcome ?? "–"}</span>
      <span>
        <b>{them || "Unknown"}</b> <small>{elo}</small>
        <br /><small>{about}</small>
      </span>
      <span className="score">
        <Score saved={saved} color={side === "w" ? "white" : "black"} rating={side === "w" ? headers.WhiteElo : headers.BlackElo} done={done} />
        <small>{[describeClock(headers.TimeControl), describeDate(headers, true)].filter(Boolean).join(", ")}</small>
      </span>
    </button>
  );
});

/** One decimal for a Full review and "~" for a Quick one, as on the review page. */
function Score({ saved, color, rating, done }: { saved: SavedGame; color: "white" | "black"; rating: string | undefined; done: number | undefined }) {
  const show = (depth: number, write: (score: number) => string) => {
    const score = hasResult(saved, depth) ? saved.results[depth]!.accuracy[color] : null;
    return score === null ? null : write(adjustForRating(score, rating));
  };
  const score = show(DEPTH.full, (n) => n.toFixed(1)) ?? show(DEPTH.quick, (n) => `~${Math.round(n)}`);
  if (score) return <b>{score}</b>;
  if (saved.problem) return <i title={saved.problem}>Not reviewed</i>;
  return <i>{done === undefined ? "Waiting" : `Reviewing, ${Math.floor((done / saved.plies) * 100)}%`}</i>;
}

export interface Note {
  text: string;
  bad?: boolean;
}

export interface NoteProps {
  note: Note | null;
  setNote: (note: Note | null) => void;
}

/** Saves everything to one file, or reads it back in. */
export function Backup({ empty = false, note, setNote }: NoteProps & { empty?: boolean }) {
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const attempt = async (work: () => Promise<string>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote({ text: await work() });
    } catch (error) {
      setNote({ text: error instanceof Error ? error.message : String(error), bad: true });
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    attempt(async () => {
      const url = URL.createObjectURL(await library.makeBackup());
      const name = `threefold-backup-${new Date().toLocaleDateString("sv")}.json`;
      Object.assign(document.createElement("a"), { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return `Saved as ${name}.`;
    });
  const restore = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    void attempt(async () => {
      const { games, reviews } = await library.restore(await chosen.text());
      return games || reviews ? `Restored ${count(games, "game")} and ${count(reviews, "review")}.` : "Everything in that backup was here already.";
    });
  };

  return (
    <section className="box">
      <h2>Backup</h2>
      <p>
        {empty
          ? "Used Threefold somewhere else? Bring your games and reviews over with a backup file."
          : "Your games are only saved in this browser, which can clear them if you stay away for a while. A backup file keeps them safe, and moves them to another device."}
      </p>
      {note && <p className={note.bad ? "problem" : "note"} role="status">{note.text}</p>}
      <div className="row">
        {!empty && <button className="btn" disabled={busy} onClick={save}>Save a backup</button>}
        <button className="btn" disabled={busy} onClick={() => file.current!.click()}>Restore a backup</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={restore} aria-label="Backup file" />
      </div>
    </section>
  );
}
