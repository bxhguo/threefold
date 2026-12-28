import { afterEach, expect, test, vi } from "vitest";
import { HAS_GAMES, LOOKUP, arrive, rememberGames } from "../src/ui/arrival.ts";

function browser(hash = "", session: Record<string, string> = {}) {
  const store = (saved: Record<string, string>) => ({
    getItem: (key: string) => saved[key] ?? null,
    setItem: (key: string, value: string) => void (saved[key] = value),
    removeItem: (key: string) => void delete saved[key],
  });
  const local: Record<string, string> = {};
  vi.stubGlobal("location", { hash });
  vi.stubGlobal("sessionStorage", store(session));
  vi.stubGlobal("localStorage", store(local));
  return { session, local };
}
afterEach(() => void vi.unstubAllGlobals());

test("a username typed on the front page is looked up once", async () => {
  const { session } = browser("", { [LOOKUP]: "example-player" });
  expect(await arrive()).toEqual({ name: "add", lookup: "example-player" });
  expect(session).toEqual({});
  expect(await arrive()).toEqual({ name: "home" });
});

test("#add opens Add games", async () => {
  browser("#add");
  expect(await arrive()).toEqual({ name: "add", lookup: undefined });
});

test("#opera opens the famous game already reviewed", async () => {
  browser("#opera");
  const screen = await arrive();
  expect(screen.name).toBe("review");
  if (screen.name === "review") expect(screen.example?.moves.length).toBe(33);
});

test("the front page learns whether there are saved games", () => {
  const { local } = browser();
  rememberGames(true);
  expect(local[HAS_GAMES]).toBe("1");
  rememberGames(false);
  expect(local[HAS_GAMES]).toBe("0");
});
