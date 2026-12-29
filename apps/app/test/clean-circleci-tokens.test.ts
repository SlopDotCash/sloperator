// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "CCIPAT_" + "aB3dEf7hJk1mNp5qRs9tUv" + "_" + "0123456789abcdef".repeat(2) + "01234567";

it("redacts circleci api tokens when cleaning a trace", () => {
  const cleaned = clean(`key is ${token} ok`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).not.toEqual([]);
});
