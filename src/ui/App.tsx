import type { Color } from "chess.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ENGINE } from "../analysis/constants.ts";
import { type Game, gameKey } from "../analysis/game.ts";
import { loadGame } from "../analysis/loadGame.ts";
import { describeDate, describeResult, describeTimeControl, findSide, type Kind } from "../analysis/pgnFile.ts";
import { library } from "../library/index.ts";
import type { Pattern } from "../practice/queue.ts";
import { Logo } from "./art.tsx";
import { AddGames, PickGame, PickSide } from "./Entry.tsx";
import { MyGames, type Note } from "./MyGames.tsx";
import { Patterns } from "./Patterns.tsx";
import { type PositionList, Positions } from "./Positions.tsx";
import { newSession, Practice, type Session } from "./Practice.tsx";
import { Review } from "./Review.tsx";
import { useLibrary } from "./useLibrary.ts";

type Screen =
  /** My games, or the ways to add some while there are none. */
  | { name: "home" }
  | { name: "add" }
  | { name: "pick"; games: string[]; source: string }
  | { name: "side"; game: Game; pgn: string }
  | { name: "patterns" }
  /** The moves behind one of the patterns. */
  | { name: "positions"; list: PositionList }
  | { name: "practice"; session: Session }
  | { name: "review"; game: Game; pgn: string; side: Color | null; start?: number };

/** The screens opened so far, tied to the browser's history so its back button works. */
function useScreens(): [Screen, number, (screen: Screen) => void] {
  const [{ screens, index }, setState] = useState<{ screens: Screen[]; index: number }>({ screens: [{ name: "home" }], index: 0 });
  /** How far down each screen was, to come back to the same place in a long list. */
  const scrolls = useRef(new Map<number, number>());
  const current = useRef(0);
  useEffect(() => {
    history.scrollRestoration = "manual";
    history.replaceState({ index: 0 }, "");
    const onPop = (event: PopStateEvent) => {
      const wanted = (event.state as { index?: number } | null)?.index ?? 0;
      scrolls.current.set(current.current, scrollY);
      setState((s) => ({ ...s, index: Math.min(wanted, s.screens.length - 1) }));
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  useLayoutEffect(() => {
    current.current = index;
    scrollTo(0, scrolls.current.get(index) ?? 0);
  }, [index]);
  const show = (screen: Screen) => {
    scrolls.current.set(index, scrollY);
    scrolls.current.delete(index + 1);
    history.pushState({ index: index + 1 }, "");
    setState({ screens: [...screens.slice(0, index + 1), screen], index: index + 1 });
  };
  return [screens[index]!, index, show];
}

function describeGame({ headers }: Game): string {
  const when = [describeTimeControl(headers.TimeControl), describeDate(headers)].filter(Boolean).join(", ");
  return [when, describeResult(headers)].filter(Boolean).map((part) => `${part}.`).join(" ");
}

export function App() {
  const [screen, index, show] = useScreens();
  const state = useLibrary();
  const [kind, setKind] = useState<Kind | null>(null);
  /** What came of a backup. Kept here because restoring one can swap the page it was started from. */
  const [note, setNote] = useState<Note | null>(null);
  useEffect(() => setNote(null), [index]);
  const home = () => show({ name: "home" });

  const patterns = () => show({ name: "patterns" });
  const practise = (pattern: Pattern | null = null) => show({ name: "practice", session: newSession(pattern) });

  /** @param start half-moves to have played when it opens */
  const open = (pgn: string, start?: number): string | null => {
    const loaded = loadGame(pgn);
    if ("error" in loaded) return loaded.error;
    const { game } = loaded;
    const side = library.sideOf(gameKey(game), game.headers);
    show(side ? { name: "review", game, pgn, side, start } : { name: "side", game, pgn });
    return null;
  };

  /** Shows the review once the side is written down. It still opens if that can't be saved. */
  const chooseSide = async (game: Game, pgn: string, side: Color | null) => {
    await library.pickSide(game, pgn, side).catch(() => {});
    show({ name: "review", game, pgn, side });
  };
  /** The side for a review, which may have been changed since the screen was opened, and whether I picked it by hand. */
  const sideFor = ({ game, side }: Extract<Screen, { name: "review" }>) => ({
    side: library.sideOf(gameKey(game), game.headers, side),
    picked: !findSide(game.headers, state.usernames),
  });

  const empty = !state.games.length && !state.importing;
  const adding = screen.name === "add" || (screen.name === "home" && empty);
  return (
    <>
      <header className="top">
        <button className="home" onClick={home} aria-label="Threefold, my games"><Logo /></button>
        <div className="about">{screen.name === "review" && describeGame(screen.game)}</div>
        {screen.name !== "home" && !empty && <button className="btn" onClick={home}>My games</button>}
        {screen.name !== "patterns" && !empty && state.ready && <button className="btn wide" onClick={patterns}>Patterns</button>}
        {screen.name !== "practice" && !empty && state.ready && <button className="btn wide" onClick={() => practise()}>Practice</button>}
        {!adding && state.ready && <button className={`btn${screen.name === "home" ? "" : " wide"}`} onClick={() => show({ name: "add" })}>Add games</button>}
      </header>
      {screen.name === "home" && !state.ready && <main className="enter" aria-busy="true" />}
      {screen.name === "home" && state.ready && !empty && <MyGames state={state} note={note} setNote={setNote} kind={kind} setKind={setKind} open={(saved) => open(saved.pgn)} showPatterns={patterns} practise={() => practise()} />}
      {screen.name === "patterns" && <Patterns state={state} kind={kind} setKind={setKind} show={(list) => show({ name: "positions", list })} />}
      {screen.name === "positions" && <Positions list={screen.list} games={state.games} open={open} practise={practise} />}
      {screen.name === "practice" && <Practice key={index} state={state} kind={kind} setKind={setKind} session={screen.session} open={open} />}
      {adding && state.ready && <AddGames state={state} note={note} setNote={setNote} open={open} pick={(games, source) => show({ name: "pick", games, source })} started={screen.name === "home" ? () => {} : home} />}
      {state.ready && (adding || screen.name === "home") && <About />}
      {screen.name === "pick" && <PickGame games={screen.games} source={screen.source} usernames={state.usernames} open={open} />}
      {screen.name === "side" && <PickSide game={screen.game} usernames={state.usernames} choose={(side) => void chooseSide(screen.game, screen.pgn, side)} />}
      {screen.name === "review" && <Review key={index} game={screen.game} pgn={screen.pgn} {...sideFor(screen)} changeSide={() => show({ name: "side", game: screen.game, pgn: screen.pgn })} start={screen.start} />}
    </>
  );
}

/** The licence says people must be told their rights and where the code is. */
function About() {
  const { BASE_URL, PROD, VITE_SOURCE_URL } = import.meta.env;
  return (
    <footer>
      Threefold is free software under the <a href={`${BASE_URL}stockfish-LICENSE.txt`}>GPL-3.0 licence</a>, with no warranty.{" "}
      {VITE_SOURCE_URL && <><a href={VITE_SOURCE_URL}>Get its code</a>. </>}
      The engine is Stockfish 19 (<a href={ENGINE.source}>its code</a>).{" "}
      {PROD && <><a href={`${BASE_URL}licences.txt`}>Other licences</a>. </>}
      Not connected to Chess.com.
    </footer>
  );
}
