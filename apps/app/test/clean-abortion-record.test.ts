// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts abortion-record when cleaning a trace", () => {
  for (const line of ["value abortion_record=hunter2secretvalue done", "value abortion_care_record=hunter2secretvalue done", "value pregnancy_termination_record=hunter2secretvalue done", "value abortion_clinic_record=hunter2secretvalue done", "value abortionRecord=hunter2secretvalue done", JSON.stringify({ "abortion_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
