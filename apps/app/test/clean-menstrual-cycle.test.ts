// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts menstrual-cycle when cleaning a trace", () => {
  for (const line of ["value menstrual_cycle_record=hunter2secretvalue done", "value period_tracking_data=hunter2secretvalue done", "value ovulation_tracking_record=hunter2secretvalue done", "value cycle_tracking_history=hunter2secretvalue done", "value menstrualCycleRecord=hunter2secretvalue done", JSON.stringify({ "menstrual_cycle_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value app_name=acme done")).toBe("value app_name=acme done");
});
