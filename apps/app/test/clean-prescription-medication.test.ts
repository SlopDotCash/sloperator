// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts prescription-medication when cleaning a trace", () => {
  for (const line of ["value prescription_number=hunter2secretvalue done", "value medication_list=hunter2secretvalue done", "value current_medications=hunter2secretvalue done", "value prescription_medication=hunter2secretvalue done", "value prescriptionNumber=hunter2secretvalue done", JSON.stringify({ "prescription_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value pharmacy_name=acme done")).toBe("value pharmacy_name=acme done");
});
