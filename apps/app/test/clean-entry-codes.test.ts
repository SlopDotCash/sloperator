// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts entry-codes when cleaning a trace", () => {
  for (const line of ["value unlock_code=hunter2secretvalue done", "value door_code=hunter2secretvalue done", "value alarm_code=hunter2secretvalue done", "value gate_code=hunter2secretvalue done", "value entry_code=hunter2secretvalue done", "value keypad_code=hunter2secretvalue done", JSON.stringify({ "unlock_code": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value door_count=3 done")).toBe("value door_count=3 done");
});
