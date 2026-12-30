// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts precise-location when cleaning a trace", () => {
  for (const line of ["value gps_coordinates=hunter2secretvalue done", "value precise_location=hunter2secretvalue done", "value gps_latitude=hunter2secretvalue done", "value gps_longitude=hunter2secretvalue done", "value gpsCoordinates=hunter2secretvalue done", JSON.stringify({ "gps_coordinates": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value location_name=jakarta done")).toBe("value location_name=jakarta done");
});
