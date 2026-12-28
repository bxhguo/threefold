import type { Screen } from "./App.tsx";

// How someone got here from the front page. It hands things over in storage, so a username never ends up in an address.

/** Session storage: the username typed on the front page, waiting to be looked up. */
export const LOOKUP = "threefold.lookup";
/** Local storage: 1 while there are saved games, so the front page can send their owner straight to them, and 0 while there are none. public/returning.js reads it too. */
export const HAS_GAMES = "threefold.has-games";

/** The username from the front page, once. */
function takeLookup(): string | undefined {
  try {
    const name = sessionStorage.getItem(LOOKUP);
    sessionStorage.removeItem(LOOKUP);
    return name ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberGames(any: boolean) {
  try {
    localStorage.setItem(HAS_GAMES, any ? "1" : "0");
  } catch {
    // The front page looks in the library itself when there's no flag.
  }
}

/** The screen to start on. */
export async function arrive(): Promise<Screen> {
  if (location.hash === "#opera") {
    const { opera } = await import("../front/opera.ts");
    return { name: "review", game: opera.game, pgn: opera.pgn, side: null, example: opera.review };
  }
  const lookup = takeLookup();
  return lookup || location.hash === "#add" ? { name: "add", lookup } : { name: "home" };
}
