import { useSyncExternalStore } from "react";
import { library } from "../library/index.ts";
import type { LibraryState } from "../library/library.ts";

export const useLibrary = (): LibraryState => useSyncExternalStore(library.subscribe, library.getState);
