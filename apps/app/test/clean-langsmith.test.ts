// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "lsv2_pt_0123456789abcdef" + "0123456789abcdef01234567";

it("redacts a LangSmith token when cleaning a trace", () => {
  const cleaned = clean(`value ${token} done`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).toContain("langsmith");
});
