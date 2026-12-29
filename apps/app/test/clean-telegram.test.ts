// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "123456789:" + "AAEabcdefghijklmnopqrstuvwxyz012345";

it("redacts a telegram bot token when cleaning a trace", () => {
  const cleaned = clean(`bot token ${token} done`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).toContain("telegram");
});
