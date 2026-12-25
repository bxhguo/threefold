import { MAX_ENGINES } from "../analysis/constants.ts";
import { startEngine } from "../engine/worker.ts";
import { BrowserStore } from "./browserStore.ts";
import { Library } from "./library.ts";

const NAMES = "threefold.usernames";
const WORK = "threefold.background-work";

/** Holds the names while the browser refuses to save them, so they work until the page closes. */
let unsaved: string[] | null = null;

function readNames(): string[] {
  if (unsaved) return unsaved;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(NAMES) ?? "[]");
    return Array.isArray(saved) ? saved.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}

function saveNames(names: string[]) {
  try {
    localStorage.setItem(NAMES, JSON.stringify(names));
    unsaved = null;
  } catch {
    unsaved = names;
  }
}

/** Holds a lock for as long as the tab is open, so only one tab at a time does background work. */
function whenAlone(start: () => void, waiting: () => void) {
  // Browsers leave locks out on plain http.
  if (!navigator.locks) return start();
  const hold = () => {
    start();
    return new Promise<never>(() => {});
  };
  void navigator.locks.request(WORK, { ifAvailable: true }, (lock) => {
    if (lock) return hold();
    waiting();
    void navigator.locks.request(WORK, hold);
  });
}

/** The one library this page uses. */
export const library = new Library({
  openStore: BrowserStore.open,
  startEngine,
  engines: Math.max(1, Math.min(MAX_ENGINES, Math.floor((navigator.hardwareConcurrency || 2) / 2))),
  readNames,
  saveNames,
  whenAlone,
  channel: typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("threefold"),
  keepData: () => void navigator.storage?.persist?.().catch(() => {}),
});

// While developing, a changed file would leave the old library running beside the new one.
import.meta.hot?.dispose(() => location.reload());
