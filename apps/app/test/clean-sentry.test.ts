// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "sntrys_eyJpYXQiOjE3MDAwMDAwMDB9_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG";

it("redacts a Sentry token when cleaning a trace", () => {
  const cleaned = clean(`value ${token} done`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).toContain("sentry");
});
