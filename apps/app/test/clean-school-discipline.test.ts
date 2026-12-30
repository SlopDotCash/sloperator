// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts school-discipline when cleaning a trace", () => {
  for (const line of ["value student_disciplinary_record=hunter2secretvalue done", "value school_suspension_record=hunter2secretvalue done", "value expulsion_record=hunter2secretvalue done", "value truancy_record=hunter2secretvalue done", "value studentDisciplinaryRecord=hunter2secretvalue done", JSON.stringify({ "student_disciplinary_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value school_name=acme done")).toBe("value school_name=acme done");
});
