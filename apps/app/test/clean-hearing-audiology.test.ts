// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts hearing-audiology when cleaning a trace", () => {
  for (const line of ["value audiogram_record=hunter2secretvalue done", "value hearing_test_record=hunter2secretvalue done", "value hearing_aid_fitting_record=hunter2secretvalue done", "value tinnitus_assessment_record=hunter2secretvalue done", "value audiogramRecord=hunter2secretvalue done", JSON.stringify({ "audiogram_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
