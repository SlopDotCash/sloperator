// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts chemotherapy-record when cleaning a trace", () => {
  for (const line of ["value chemotherapy_session_record=hunter2secretvalue done", "value chemo_treatment_record=hunter2secretvalue done", "value radiation_therapy_record=hunter2secretvalue done", "value oncology_treatment_record=hunter2secretvalue done", "value chemotherapySessionRecord=hunter2secretvalue done", JSON.stringify({ "chemotherapy_session_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
