// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts employment-history when cleaning a trace", () => {
  for (const line of ["value employment_history=hunter2secretvalue done", "value performance_review_notes=hunter2secretvalue done", "value disciplinary_record=hunter2secretvalue done", "value termination_reason=hunter2secretvalue done", "value employmentHistory=hunter2secretvalue done", JSON.stringify({ "employment_history": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value employer_name=acme done")).toBe("value employer_name=acme done");
});
