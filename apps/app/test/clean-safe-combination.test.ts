// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts safe-combination when cleaning a trace", () => {
  for (const line of ["value safe_combination=hunter2secretvalue done", "value locker_combination=hunter2secretvalue done", "value vault_combination=hunter2secretvalue done", "value safeCombination=hunter2secretvalue done", JSON.stringify({ "safe_combination": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value safe_model=acme done")).toBe("value safe_model=acme done");
});
