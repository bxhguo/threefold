import type { Color } from "chess.js";
import { useEffect, useState } from "react";
import type { Game } from "../analysis/game.ts";
import { loadGame } from "../analysis/loadGame.ts";
import { describeDate, describeResult, describeTimeControl, findSide } from "../analysis/pgnFile.ts";
import { Logo } from "./art.tsx";
import { AddGame, PickGame, PickSide } from "./Entry.tsx";
import { Review } from "./Review.tsx";

type Screen =
  | { name: "add" }
  | { name: "pick"; games: string[]; source: string }
  | { name: "side"; game: Game }
  | { name: "review"; game: Game; side: Color | null };

/** The screens opened so far, tied to the browser's history so its back button works. */
function useScreens(): [Screen, number, (screen: Screen) => void] {
  const [{ screens, index }, setState] = useState<{ screens: Screen[]; index: number }>({ screens: [{ name: "add" }], index: 0 });
  useEffect(() => {
    history.replaceState({ index: 0 }, "");
    const onPop = (event: PopStateEvent) => {
      const wanted = (event.state as { index?: number } | null)?.index ?? 0;
      setState((s) => ({ ...s, index: Math.min(wanted, s.screens.length - 1) }));
    };
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const show = (screen: Screen) => {
    history.pushState({ index: index + 1 }, "");
    setState({ screens: [...screens.slice(0, index + 1), screen], index: index + 1 });
    scrollTo(0, 0);
  };
  return [screens[index]!, index, show];
}

const STORE = "threefold.usernames";

function useUsernames(): [string[], (names: string[]) => void] {
  const [names, setNames] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? "[]");
      return Array.isArray(saved) ? saved.filter((name) => typeof name === "string") : [];
    } catch {
      return [];
    }
  });
  const save = (next: string[]) => {
    setNames(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      // Storage can be switched off. The names still work until the page closes.
    }
  };
  return [names, save];
}

function describeGame({ headers }: Game): string {
  const when = [describeTimeControl(headers.TimeControl), describeDate(headers)].filter(Boolean).join(", ");
  return [when, describeResult(headers)].filter(Boolean).map((part) => `${part}.`).join(" ");
}

export function App() {
  const [screen, index, show] = useScreens();
  const [usernames, setUsernames] = useUsernames();

  const open = (pgn: string): string | null => {
    const loaded = loadGame(pgn);
    if ("error" in loaded) return loaded.error;
    const side = findSide(loaded.game.headers, usernames);
    show(side ? { name: "review", game: loaded.game, side } : { name: "side", game: loaded.game });
    return null;
  };

  return (
    <>
      <header className="top">
        <Logo />
        <div className="about">{screen.name === "review" && describeGame(screen.game)}</div>
        {screen.name !== "add" && <button className="btn" onClick={() => show({ name: "add" })}>Add a game</button>}
      </header>
      {screen.name === "add" && <AddGame open={open} pick={(games, source) => show({ name: "pick", games, source })} usernames={usernames} setUsernames={setUsernames} />}
      {screen.name === "pick" && <PickGame games={screen.games} source={screen.source} usernames={usernames} open={open} />}
      {screen.name === "side" && <PickSide game={screen.game} usernames={usernames} choose={(side) => show({ name: "review", game: screen.game, side })} />}
      {screen.name === "review" && <Review key={index} game={screen.game} side={screen.side} />}
    </>
  );
}
