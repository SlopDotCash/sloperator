// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts blood-pressure when cleaning a trace", () => {
  for (const line of ["value blood_pressure_record=hunter2secretvalue done", "value systolic_pressure_value=hunter2secretvalue done", "value diastolic_pressure_value=hunter2secretvalue done", "value blood_pressure_history=hunter2secretvalue done", "value bloodPressureRecord=hunter2secretvalue done", JSON.stringify({ "blood_pressure_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value measurement_device=acme done")).toBe("value measurement_device=acme done");
});
