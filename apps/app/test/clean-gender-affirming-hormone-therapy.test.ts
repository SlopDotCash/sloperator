// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts gender-affirming-hormone-therapy when cleaning a trace", () => {
  for (const line of ["value gender_affirming_care_record=hunter2secretvalue done", "value hormone_therapy_record=hunter2secretvalue done", "value testosterone_therapy_record=hunter2secretvalue done", "value estrogen_therapy_record=hunter2secretvalue done", "value genderAffirmingCareRecord=hunter2secretvalue done", JSON.stringify({ "gender_affirming_care_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
