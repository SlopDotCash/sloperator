// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts license-plate when cleaning a trace", () => {
  for (const line of ["value license_plate=hunter2secretvalue done", "value license_plate_number=hunter2secretvalue done", "value plate_number=hunter2secretvalue done", "value vehicle_plate=hunter2secretvalue done", "value licensePlate=hunter2secretvalue done", JSON.stringify({ "license_plate": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value plate_color=white done")).toBe("value plate_color=white done");
});
