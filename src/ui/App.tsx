import type { Color } from "chess.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GameReview } from "../analysis/analyze.ts";
import { ENGINE } from "../analysis/constants.ts";
import { type Game, gameKey } from "../analysis/game.ts";
import { loadGame } from "../analysis/loadGame.ts";
import { describeDate, describeResult, describeTimeControl, findSide, type Kind } from "../analysis/pgnFile.ts";
import { library } from "../library/index.ts";
import type { Pattern } from "../practice/queue.ts";
import { rememberGames } from "./arrival.ts";
import { Logo } from "./art.tsx";
import { AddGames, PickGame, PickSide } from "./Entry.tsx";
import { MyGames, type Note } from "./MyGames.tsx";
import { Patterns } from "./Patterns.tsx";
import { type PositionList, Positions } from "./Positions.tsx";
import { newSession, Practice, type Session } from "./Practice.tsx";
import { Review } from "./Review.tsx";
import { useLibrary } from "./useLibrary.ts";

export type Screen =
  /** My games, or the ways to add some while there are none. */
  | { name: "home" }
  /** With a username typed on the front page, that player's games are looked up straight away. */
  | { name: "add"; lookup?: string }
  | { name: "pick"; games: string[]; source: string }
  | { name: "side"; game: Game; pgn: string }
  | { name: "patterns" }
  /** The moves behind one of the patterns. */
  | { name: "positions"; list: PositionList }
  | { name: "practice"; session: Session }
  | { name: "review"; game: Game; pgn: string; side: Color | null; start?: number; /** An example that's already reviewed. It isn't saved. */ example?: GameReview };

/** The screens opened so far, tied to the browser's history so its back button works. */
function useScreens(first: Screen): [Screen, number, (screen: Screen) => void] {
  const [{ screens, index }, setState] = useState<{ screens: Screen[]; index: number }>({ screens: [first], index: 0 });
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
    // Without the #part a link from the front page may have come with, so reloading later opens My games.
    history.pushState({ index: index + 1 }, "", location.pathname);
    setState({ screens: [...screens.slice(0, index + 1), screen], index: index + 1 });
  };
  return [screens[index]!, index, show];
}

function describeGame({ headers }: Game): string {
  const when = [describeTimeControl(headers.TimeControl), describeDate(headers)].filter(Boolean).join(", ");
  return [when, describeResult(headers)].filter(Boolean).map((part) => `${part}.`).join(" ");
}

export function App({ first }: { first: Screen }) {
  const [screen, index, show] = useScreens(first);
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
  const sideFor = ({ game, side, example }: Extract<Screen, { name: "review" }>) => ({
    side: example ? side : library.sideOf(gameKey(game), game.headers, side),
    picked: !example && !findSide(game.headers, state.usernames),
  });

  const empty = !state.games.length && !state.importing;
  const adding = screen.name === "add" || (screen.name === "home" && empty);
  useEffect(() => {
    if (state.ready) rememberGames(!empty && !state.unsaved);
  }, [state.ready, state.unsaved, empty]);
  // The button that was pressed goes with the old screen, so the keyboard and screen readers are moved to the new one.
  // A first import swaps Add games for My games without a new index.
  const place = `${index} ${adding}`;
  const focused = useRef<string>(undefined);
  useEffect(() => {
    const main = document.querySelector("main");
    const heading = main?.querySelector("h1")?.textContent;
    document.title = heading ? `${heading} | Threefold` : "Threefold";
    if (!main || !state.ready || focused.current === place) return;
    const opening = focused.current === undefined;
    focused.current = place;
    if (opening) return;
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
  }, [place, state.ready]);
  const links = [
    { name: "My games", go: home, here: screen.name === "home" },
    { name: "Patterns", go: patterns, here: screen.name === "patterns" || screen.name === "positions" },
    { name: "Practice", go: () => practise(), here: screen.name === "practice" },
  ];
  return (
    <>
      <header className="top">
        {empty
          ? <a className="home" href={FRONT_PAGE} aria-label="Threefold, what it does"><Logo /></a>
          : <button className="home" onClick={home} aria-label="Threefold, my games"><Logo /></button>}
        {!empty && state.ready && screen.name !== "review" && (
          <nav aria-label="Main">
            {links.map(({ name, go, here }) => <button key={name} aria-current={here ? "page" : undefined} onClick={go}>{name}</button>)}
          </nav>
        )}
        <div className="about">{screen.name === "review" && describeGame(screen.game)}</div>
        {!empty && screen.name === "review" && <button className="btn" onClick={home}>My games</button>}
        {!adding && state.ready && (empty || screen.name !== "review") && <button className="btn main" onClick={() => show({ name: "add" })}>Add games</button>}
      </header>
      {screen.name === "home" && !state.ready && <main className="enter" aria-busy="true" />}
      {screen.name === "home" && state.ready && !empty && <MyGames state={state} note={note} setNote={setNote} kind={kind} setKind={setKind} open={(saved) => open(saved.pgn)} showPatterns={patterns} practise={() => practise()} />}
      {screen.name === "patterns" && <Patterns state={state} kind={kind} setKind={setKind} show={(list) => show({ name: "positions", list })} />}
      {screen.name === "positions" && <Positions list={screen.list} games={state.games} open={open} practise={practise} />}
      {screen.name === "practice" && <Practice key={index} state={state} kind={kind} setKind={setKind} session={screen.session} open={open} />}
      {adding && state.ready && <AddGames state={state} note={note} setNote={setNote} lookup={screen.name === "add" ? screen.lookup : undefined} open={open} pick={(games, source) => show({ name: "pick", games, source })} started={screen.name === "home" ? () => {} : home} />}
      {state.ready && (adding || screen.name === "home") && <About />}
      {screen.name === "pick" && <PickGame games={screen.games} source={screen.source} usernames={state.usernames} open={open} />}
      {screen.name === "side" && <PickSide game={screen.game} usernames={state.usernames} choose={(side) => void chooseSide(screen.game, screen.pgn, side)} />}
      {screen.name === "review" && <Review key={index} game={screen.game} pgn={screen.pgn} {...sideFor(screen)} changeSide={() => show({ name: "side", game: screen.game, pgn: screen.pgn })} start={screen.start} example={screen.example} />}
    </>
  );
}

/** With a #part, because without one it sends anyone with saved games back here. */
const FRONT_PAGE = `${import.meta.env.BASE_URL}#top`;

/** The licence says people must be told their rights and where the code is. */
function About() {
  const { BASE_URL, PROD, VITE_SOURCE_URL } = import.meta.env;
  return (
    <footer>
      <a href={FRONT_PAGE}>What Threefold does</a>. It's free software under the <a href={`${BASE_URL}stockfish-LICENSE.txt`}>GPL-3.0 licence</a>, with no warranty.{" "}
      {VITE_SOURCE_URL && <><a href={VITE_SOURCE_URL}>Get its code</a>. </>}
      The engine is Stockfish 19 (<a href={ENGINE.source}>its code</a>).{" "}
      {PROD && <><a href={`${BASE_URL}licences.txt`}>Other licences</a>. </>}
      Not connected to Chess.com.
    </footer>
  );
}
