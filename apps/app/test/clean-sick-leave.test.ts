// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts sick-leave when cleaning a trace", () => {
  for (const line of ["value sick_leave_record=hunter2secretvalue done", "value leave_balance=hunter2secretvalue done", "value pto_balance=hunter2secretvalue done", "value absence_record=hunter2secretvalue done", "value sickLeaveRecord=hunter2secretvalue done", JSON.stringify({ "sick_leave_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value leave_type=annual done")).toBe("value leave_type=annual done");
});
