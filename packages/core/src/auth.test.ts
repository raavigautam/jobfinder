import { describe, expect, it } from "vitest";
import { isAllowedEmail, tokenMatches } from "./auth";

describe("isAllowedEmail", () => {
  it("allows only the configured email, case-insensitively", () => {
    expect(isAllowedEmail("Me@Example.com", "me@example.com")).toBe(true);
    expect(isAllowedEmail("other@example.com", "me@example.com")).toBe(false);
  });

  it("fails closed when anything is missing or unverified", () => {
    expect(isAllowedEmail(undefined, "me@example.com")).toBe(false);
    expect(isAllowedEmail("me@example.com", undefined)).toBe(false);
    expect(isAllowedEmail("me@example.com", "")).toBe(false);
    expect(isAllowedEmail("me@example.com", "me@example.com", false)).toBe(false);
  });
});

describe("tokenMatches", () => {
  it("matches only the exact token", () => {
    expect(tokenMatches("abc123", "abc123")).toBe(true);
    expect(tokenMatches("abc124", "abc123")).toBe(false);
    expect(tokenMatches("abc", "abc123")).toBe(false);
  });

  it("is disabled when no token is configured", () => {
    expect(tokenMatches("", undefined)).toBe(false);
    expect(tokenMatches("anything", undefined)).toBe(false);
    expect(tokenMatches(null, "abc")).toBe(false);
  });
});
