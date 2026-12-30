// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts hospice-care when cleaning a trace", () => {
  for (const line of ["value hospice_care_record=hunter2secretvalue done", "value palliative_care_record=hunter2secretvalue done", "value end_of_life_care_record=hunter2secretvalue done", "value advance_directive_record=hunter2secretvalue done", "value hospiceCareRecord=hunter2secretvalue done", JSON.stringify({ "hospice_care_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value facility_name=acme done")).toBe("value facility_name=acme done");
});
