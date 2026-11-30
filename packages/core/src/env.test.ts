import { describe, expect, it } from "vitest";
import { parseServerEnv } from "./env";

const valid = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  AUTH_SECRET: "x".repeat(32),
  AUTH_GOOGLE_ID: "id.apps.googleusercontent.com",
  AUTH_GOOGLE_SECRET: "secret",
  ALLOWED_EMAIL: "me@example.com",
};

describe("parseServerEnv", () => {
  it("accepts a complete environment and treats empty optionals as unset", () => {
    const env = parseServerEnv({ ...valid, SHARE_TOKEN: "", ANTHROPIC_API_KEY: "" });
    expect(env.SHARE_TOKEN).toBeUndefined();
    expect(env.ALLOWED_EMAIL).toBe("me@example.com");
  });

  it("names every missing or invalid variable", () => {
    expect(() => parseServerEnv({ ...valid, ALLOWED_EMAIL: "nope", AUTH_SECRET: "" })).toThrow(
      /ALLOWED_EMAIL[\s\S]*AUTH_SECRET|AUTH_SECRET[\s\S]*ALLOWED_EMAIL/,
    );
  });
});
