// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts property-valuation when cleaning a trace", () => {
  for (const line of ["value property_valuation_amount=hunter2secretvalue done", "value home_appraisal_value=hunter2secretvalue done", "value property_tax_amount=hunter2secretvalue done", "value land_ownership_record=hunter2secretvalue done", "value propertyValuationAmount=hunter2secretvalue done", JSON.stringify({ "property_valuation_amount": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value property_type=house done")).toBe("value property_type=house done");
});
