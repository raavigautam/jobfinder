import type { Source } from "./types";

/** Stub (M0). Implemented in a later milestone — see BRD §5.2. */
export const manualSource: Source = {
  name: "manual",
  async fetch() {
    return [];
  },
};
