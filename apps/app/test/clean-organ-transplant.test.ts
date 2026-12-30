// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts organ-transplant when cleaning a trace", () => {
  for (const line of ["value organ_transplant_record=hunter2secretvalue done", "value transplant_waitlist_record=hunter2secretvalue done", "value organ_donor_record=hunter2secretvalue done", "value bone_marrow_donor_record=hunter2secretvalue done", "value organTransplantRecord=hunter2secretvalue done", JSON.stringify({ "organ_transplant_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
