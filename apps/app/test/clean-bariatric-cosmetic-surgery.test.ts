// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts bariatric-cosmetic-surgery when cleaning a trace", () => {
  for (const line of ["value bariatric_surgery_record=hunter2secretvalue done", "value cosmetic_surgery_record=hunter2secretvalue done", "value breast_augmentation_record=hunter2secretvalue done", "value gastric_bypass_record=hunter2secretvalue done", "value bariatricSurgeryRecord=hunter2secretvalue done", JSON.stringify({ "bariatric_surgery_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
