// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts body-weight when cleaning a trace", () => {
  for (const line of ["value body_weight_record=hunter2secretvalue done", "value bmi_value=hunter2secretvalue done", "value body_fat_percentage=hunter2secretvalue done", "value waist_circumference_record=hunter2secretvalue done", "value bodyWeightRecord=hunter2secretvalue done", JSON.stringify({ "body_weight_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value weight_unit=kg done")).toBe("value weight_unit=kg done");
});
