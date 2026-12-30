// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts dental-record when cleaning a trace", () => {
  for (const line of ["value dental_record=hunter2secretvalue done", "value dental_treatment_record=hunter2secretvalue done", "value orthodontic_record=hunter2secretvalue done", "value dental_xray_record=hunter2secretvalue done", "value dentalRecord=hunter2secretvalue done", JSON.stringify({ "dental_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value dentist_name=acme done")).toBe("value dentist_name=acme done");
});
