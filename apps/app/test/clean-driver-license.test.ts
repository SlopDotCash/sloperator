// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts driver-license when cleaning a trace", () => {
  for (const line of ["value driver_license=hunter2secretvalue done", "value drivers_license=hunter2secretvalue done", "value driver_license_number=hunter2secretvalue done", "value driving_licence=hunter2secretvalue done", JSON.stringify({ "driver_license": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value license_class=b done")).toBe("value license_class=b done");
});
