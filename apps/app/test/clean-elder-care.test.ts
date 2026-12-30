// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts elder-care when cleaning a trace", () => {
  for (const line of ["value elder_care_record=hunter2secretvalue done", "value nursing_home_record=hunter2secretvalue done", "value home_health_aide_record=hunter2secretvalue done", "value assisted_living_record=hunter2secretvalue done", "value elderCareRecord=hunter2secretvalue done", JSON.stringify({ "elder_care_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value care_facility_name=acme done")).toBe("value care_facility_name=acme done");
});
