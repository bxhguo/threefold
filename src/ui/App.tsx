import type { Color } from "chess.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Game, gameKey } from "../analysis/game.ts";
import { loadGame } from "../analysis/loadGame.ts";
import { describeDate, describeResult, describeTimeControl, type Kind } from "../analysis/pgnFile.ts";
import { library } from "../library/index.ts";
import { Logo } from "./art.tsx";
import { AddGames, PickGame, PickSide } from "./Entry.tsx";
import { MyGames } from "./MyGames.tsx";
import { Review } from "./Review.tsx";
import { useLibrary } from "./useLibrary.ts";

type Screen =
  /** My games, or the ways to add some while there are none. */
  | { name: "home" }
  | { name: "add" }
  | { name: "pick"; games: string[]; source: string }
  | { name: "side"; game: Game; pgn: string }
  | { name: "review"; game: Game; pgn: string; side: Color | null };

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
  const home = () => show({ name: "home" });

  const open = (pgn: string): string | null => {
    const loaded = loadGame(pgn);
    if ("error" in loaded) return loaded.error;
    const { game } = loaded;
    const side = library.sideOf(gameKey(game), game.headers);
    show(side ? { name: "review", game, pgn, side } : { name: "side", game, pgn });
    return null;
  };

  const empty = !state.games.length && !state.importing;
  const adding = screen.name === "add" || (screen.name === "home" && empty);
  return (
    <>
      <header className="top">
        <button className="home" onClick={home} aria-label="Threefold, my games"><Logo /></button>
        <div className="about">{screen.name === "review" && describeGame(screen.game)}</div>
        {screen.name !== "home" && !empty && <button className="btn" onClick={home}>My games</button>}
        {!adding && state.ready && <button className="btn" onClick={() => show({ name: "add" })}>Add games</button>}
      </header>
      {screen.name === "home" && !state.ready && <main className="enter" aria-busy="true" />}
      {screen.name === "home" && state.ready && !empty && <MyGames state={state} kind={kind} setKind={setKind} open={(saved) => open(saved.pgn)} />}
      {adding && state.ready && <AddGames state={state} open={open} pick={(games, source) => show({ name: "pick", games, source })} started={screen.name === "home" ? () => {} : home} />}
      {screen.name === "pick" && <PickGame games={screen.games} source={screen.source} usernames={state.usernames} open={open} />}
      {screen.name === "side" && <PickSide game={screen.game} usernames={state.usernames} choose={(side) => show({ ...screen, name: "review", side })} />}
      {screen.name === "review" && <Review key={index} game={screen.game} pgn={screen.pgn} side={screen.side} />}
    </>
  );
}
