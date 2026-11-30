import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));

describe("cron stubs", () => {
  for (const job of ["discover", "digest"]) {
    it(`${job} logs and exits 0`, () => {
      const out = execFileSync("pnpm", ["exec", "tsx", `jobs/${job}.ts`], {
        cwd: root,
        encoding: "utf8",
      });
      expect(out).toContain(`[${job}] stub run`);
    });
  }
});
