// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts surgery-record when cleaning a trace", () => {
  for (const line of ["value surgery_record=hunter2secretvalue done", "value operative_report_record=hunter2secretvalue done", "value anesthesia_record=hunter2secretvalue done", "value surgical_procedure_record=hunter2secretvalue done", "value surgeryRecord=hunter2secretvalue done", JSON.stringify({ "surgery_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
