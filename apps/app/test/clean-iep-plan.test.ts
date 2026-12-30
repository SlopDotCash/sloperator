// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts iep-plan when cleaning a trace", () => {
  for (const line of ["value individualized_education_plan_record=hunter2secretvalue done", "value iep_meeting_record=hunter2secretvalue done", "value section_504_plan_record=hunter2secretvalue done", "value special_education_record=hunter2secretvalue done", "value individualizedEducationPlanRecord=hunter2secretvalue done", JSON.stringify({ "individualized_education_plan_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value school_name=acme done")).toBe("value school_name=acme done");
});
