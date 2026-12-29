// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "lsv2_pt_" + "0123456789abcdef0123456789abcdef" + "_" + "0123456789";

it("redacts langsmith tokens when cleaning a trace", () => {
  const cleaned = clean(`key is ${token} ok`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).not.toEqual([]);
});
