// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "AGE-SECRET-KEY-1QPZRY9X8" + "GF2TVDW0S3JN54KHCE6MUA7LQPZRY9X8GF2TVDW0S3JN54KHCE";

it("redacts an age secret key when cleaning a trace", () => {
  const cleaned = clean(`value ${token} done`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).toContain("age");
});
