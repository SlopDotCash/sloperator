// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts blood-transfusion-bone-marrow when cleaning a trace", () => {
  for (const line of ["value blood_transfusion_record=hunter2secretvalue done", "value bone_marrow_record=hunter2secretvalue done", "value stem_cell_transplant_record=hunter2secretvalue done", "value marrow_donor_record=hunter2secretvalue done", "value bloodTransfusionRecord=hunter2secretvalue done", JSON.stringify({ "blood_transfusion_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
