// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts childcare-record when cleaning a trace", () => {
  for (const line of ["value childcare_record=hunter2secretvalue done", "value daycare_attendance_record=hunter2secretvalue done", "value babysitter_schedule_record=hunter2secretvalue done", "value nanny_schedule_record=hunter2secretvalue done", "value childcareRecord=hunter2secretvalue done", JSON.stringify({ "childcare_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value provider_name=acme done")).toBe("value provider_name=acme done");
});
