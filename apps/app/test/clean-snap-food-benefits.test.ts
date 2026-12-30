// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts snap-food-benefits when cleaning a trace", () => {
  for (const line of ["value snap_benefits_record=hunter2secretvalue done", "value food_stamp_record=hunter2secretvalue done", "value food_assistance_record=hunter2secretvalue done", "value nutrition_assistance_record=hunter2secretvalue done", "value snapBenefitsRecord=hunter2secretvalue done", JSON.stringify({ "snap_benefits_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
