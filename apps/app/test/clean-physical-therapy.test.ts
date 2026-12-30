// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts physical-therapy when cleaning a trace", () => {
  for (const line of ["value physical_therapy_record=hunter2secretvalue done", "value occupational_therapy_record=hunter2secretvalue done", "value speech_therapy_record=hunter2secretvalue done", "value rehabilitation_plan_record=hunter2secretvalue done", "value physicalTherapyRecord=hunter2secretvalue done", JSON.stringify({ "physical_therapy_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
