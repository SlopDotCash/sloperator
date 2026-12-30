// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts homeless-services when cleaning a trace", () => {
  for (const line of ["value homeless_shelter_stay_record=hunter2secretvalue done", "value housing_assistance_record=hunter2secretvalue done", "value food_bank_visit_record=hunter2secretvalue done", "value soup_kitchen_visit_record=hunter2secretvalue done", "value homelessShelterStayRecord=hunter2secretvalue done", JSON.stringify({ "homeless_shelter_stay_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value shelter_name=acme done")).toBe("value shelter_name=acme done");
});
