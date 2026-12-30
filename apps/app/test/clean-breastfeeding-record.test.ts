// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts breastfeeding-record when cleaning a trace", () => {
  for (const line of ["value breastfeeding_record=hunter2secretvalue done", "value lactation_record=hunter2secretvalue done", "value postpartum_record=hunter2secretvalue done", "value newborn_feeding_record=hunter2secretvalue done", "value breastfeedingRecord=hunter2secretvalue done", JSON.stringify({ "breastfeeding_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
