// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts property-deed when cleaning a trace", () => {
  for (const line of ["value property_deed_record=hunter2secretvalue done", "value land_title_record=hunter2secretvalue done", "value deed_transfer_record=hunter2secretvalue done", "value title_insurance_record=hunter2secretvalue done", "value propertyDeedRecord=hunter2secretvalue done", JSON.stringify({ "property_deed_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value county_name=acme done")).toBe("value county_name=acme done");
});
