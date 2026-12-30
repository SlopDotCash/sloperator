// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts blood-type when cleaning a trace", () => {
  for (const line of ["value blood_type=hunter2secretvalue done", "value blood_group=hunter2secretvalue done", "value abo_blood_group=hunter2secretvalue done", "value rh_factor=hunter2secretvalue done", "value bloodType=hunter2secretvalue done", JSON.stringify({ "blood_type": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value blood_bank_name=acme done")).toBe("value blood_bank_name=acme done");
});
