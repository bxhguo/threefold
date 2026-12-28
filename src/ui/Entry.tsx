import type { Color } from "chess.js";
import { type ChangeEvent, type FormEvent, useMemo, useRef, useState } from "react";
import type { Game } from "../analysis/game.ts";
import {
  describeDate, describeOpening, describeTimeControl, findSide, type Headers, outcomeFor, readHeaders, splitGames,
} from "../analysis/pgnFile.ts";
import { library } from "../library/index.ts";
import type { LibraryState } from "../library/library.ts";
import { Piece } from "./art.tsx";
import { ImportGames } from "./ImportGames.tsx";
import { Backup, type NoteProps, Unsaved } from "./MyGames.tsx";

interface AddProps extends NoteProps {
  state: LibraryState;
  /** A username to look up straight away. */
  lookup?: string;
  /** Opens one game. Returns what is wrong with it, or null if it opened. */
  open: (pgn: string) => string | null;
  pick: (games: string[], source: string) => void;
  /** Called once an import is under way. */
  started: () => void;
}

export function AddGames({ state, note, setNote, lookup, open, pick, started }: AddProps) {
  const [pgn, setPgn] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = (text: string, source: string) => {
    const games = splitGames(text);
    if (games.length > 1) pick(games, source);
    else setProblem(games.length ? open(games[0]!) : "There's no game here yet. Paste a PGN or choose a file.");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    load(pgn, "Your paste");
  };
  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    try {
      load(await chosen.text(), chosen.name);
    } catch {
      setProblem(`${chosen.name} couldn't be read.`);
    }
  };

  return (
    <main className="enter adding">
      <h1>Add games</h1>
      {state.unsaved && <Unsaved />}
      <div className="cols">
        <ImportGames usernames={state.usernames} lookup={lookup} started={started} />
        <form className="box paste" onSubmit={submit}>
          <label htmlFor="pgn">Or paste one game as a PGN</label>
          <textarea
            id="pgn"
            value={pgn}
            onChange={(event) => { setPgn(event.target.value); setProblem(null); }}
            placeholder={'[Event "Live Chess"]\n1. e4 e5 2. Nf3 ...'}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
          />
          {problem && <p className="problem" role="alert">{problem}</p>}
          <div className="row">
            <button className="btn">Review game</button>
            <button type="button" className="btn" onClick={() => file.current!.click()}>Choose a PGN file</button>
            <input ref={file} type="file" hidden onChange={readFile} aria-label="PGN file" />
            <small>A file can hold a whole month of games.</small>
          </div>
        </form>
        <Usernames usernames={state.usernames} />
        {!state.games.length && <Backup empty note={note} setNote={setNote} />}
      </div>
    </main>
  );
}

function Usernames({ usernames }: { usernames: string[] }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    library.addUsername(draft);
    setDraft("");
  };
  return (
    <form className="box" onSubmit={(event) => { event.preventDefault(); add(); }}>
      <label htmlFor="name">Your chess.com usernames</label>
      <div className="names">
        {usernames.map((name) => (
          <span key={name}>
            {name}
            <button type="button" aria-label={`Remove ${name}`} onClick={() => library.setUsernames(usernames.filter((n) => n !== name))}>×</button>
          </span>
        ))}
        <input
          id="name"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={add}
          placeholder={usernames.length ? "Add another" : "Add your username"}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
        />
      </div>
      <div className="row"><small>These decide which side was yours and which games are listed. Keep old names here if you've changed yours.</small></div>
    </form>
  );
}

interface PickProps {
  games: string[];
  source: string;
  usernames: string[];
  open: (pgn: string) => string | null;
}

const newestFirst = (a: Headers, b: Headers) => {
  const when = (h: Headers) => `${h.UTCDate ?? h.Date ?? ""} ${h.UTCTime ?? ""}`;
  return when(b).localeCompare(when(a));
};

export function PickGame({ games, source, usernames, open }: PickProps) {
  const [problem, setProblem] = useState<string | null>(null);
  const rows = useMemo(
    () => games.map((pgn) => ({ pgn, headers: readHeaders(pgn) })).sort((a, b) => newestFirst(a.headers, b.headers)),
    [games],
  );
  return (
    <main className="enter narrow">
      <h1>Pick a game</h1>
      <p>{source} has {games.length} games, newest first.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="list">
        {rows.map(({ pgn, headers }, i) => <Row key={i} headers={headers} usernames={usernames} onClick={() => setProblem(open(pgn))} />)}
      </div>
    </main>
  );
}

function Row({ headers, usernames, onClick }: { headers: Headers; usernames: string[]; onClick: () => void }) {
  const side = findSide(headers, usernames);
  const outcome = side && outcomeFor(side, headers);
  const { White = "White", Black = "Black", WhiteElo, BlackElo, Result = "*" } = headers;
  const about = [describeOpening(headers), side && `you were ${side === "w" ? "White" : "Black"}`].filter(Boolean).join(", ");
  return (
    <button onClick={onClick}>
      <span className={`res${outcome === "Won" ? " won" : outcome === "Draw" ? " draw" : ""}`}>{outcome ?? Result.replace("1/2-1/2", "½-½")}</span>
      <span>
        {side ? <><b>{side === "w" ? Black : White}</b> <small>{side === "w" ? BlackElo : WhiteElo}</small></> : <b>{White} and {Black}</b>}
        {about && <><br /><small>{about}</small></>}
      </span>
      <small>{describeTimeControl(headers.TimeControl)}<br />{describeDate(headers, true)}</small>
    </button>
  );
}

export function PickSide({ game, usernames, choose }: { game: Game; usernames: string[]; choose: (side: Color | null) => void }) {
  const names = { w: game.headers.White || "White", b: game.headers.Black || "Black" };
  const both = usernames.length > 0 && findSide({ White: names.w }, usernames) && findSide({ Black: names.b }, usernames);
  return (
    <main className="enter narrow">
      <h1>Which player are you?</h1>
      <p>
        {both ? "Both names are yours."
          : usernames.length ? `Neither name matches ${new Intl.ListFormat("en", { type: "disjunction" }).format(usernames)}.`
          : "Save your username under Add games to skip this question."}
      </p>
      <div className="sides">
        {(["w", "b"] as const).map((color) => (
          <button key={color} onClick={() => choose(color)}>
            <i><Piece code={`${color}K`} /></i>
            <span><b>{names[color]}</b>{color === "w" ? "White" : "Black"}</span>
          </button>
        ))}
      </div>
      <div className="row"><button className="btn" onClick={() => choose(null)}>Neither, just show the game</button></div>
    </main>
  );
}
