// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts vehicle-vin when cleaning a trace", () => {
  for (const line of ["value vin=hunter2secretvalue done", "value vehicle_vin=hunter2secretvalue done", "value vehicle_identification_number=hunter2secretvalue done", "value vin=hunter2secretvalue done", JSON.stringify({ "vin": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value vin_year=2024 done")).toBe("value vin_year=2024 done");
});
