import { describe, expect, it } from "vitest";
import { summarise } from "./run";

describe("eval summary", () => {
  it("counts agreement and fills the evaluator × you matrix", () => {
    const s = summarise([
      { id: "a", expected: "APPLY", got: "APPLY", score: 80 },
      { id: "b", expected: "SKIP", got: "MAYBE", score: 60 },
      { id: "c", expected: "SKIP", got: "SKIP", score: 30 },
    ]);
    expect(s).toMatchObject({ total: 3, agreed: 2 });
    expect(s.matrix.MAYBE.SKIP).toBe(1);
  });
});
