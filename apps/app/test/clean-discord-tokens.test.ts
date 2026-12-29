// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "aB3dEf7hJk1mNp5qRs9tUvWx" + "." + "aB3dEf" + "." + "7hJk1mNp5qRs9tUvWxYz2A4c6E8";

it("redacts discord tokens when cleaning a trace", () => {
  const cleaned = clean(`key is ${token} ok`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).not.toEqual([]);
});
