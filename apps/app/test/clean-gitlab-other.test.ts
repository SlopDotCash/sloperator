// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "gldt-abcdefghi" + "jklmnopqrstuvwx",
  "glrt-abcdefghi" + "jklmnopqrstuvwx",
  "glptt-abcdefghi" + "jklmnopqrstuvwx",
  "glsoat-abcdefgh" + "ijklmnopqrstuvwx",
];

it("redacts GitLab deploy, runner and trigger tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("gitlab");
  }
});
