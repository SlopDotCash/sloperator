// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts academic-misconduct when cleaning a trace", () => {
  for (const line of ["value academic_misconduct_record=hunter2secretvalue done", "value plagiarism_record=hunter2secretvalue done", "value academic_probation_record=hunter2secretvalue done", "value grade_appeal_record=hunter2secretvalue done", "value academicMisconductRecord=hunter2secretvalue done", JSON.stringify({ "academic_misconduct_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value school_name=acme done")).toBe("value school_name=acme done");
});
