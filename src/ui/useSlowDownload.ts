import { useSyncExternalStore } from "react";
import { slowDownload } from "../engine/worker.ts";

/** What to say while the engine is taking a while to download, or null when it isn't. */
export const useSlowDownload = (): string | null =>
  useSyncExternalStore(slowDownload.subscribe, slowDownload.get) ? "Downloading the engine. This can take a few minutes on a slow connection." : null;
