// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts vehicle-telematics when cleaning a trace", () => {
  for (const line of ["value vehicle_telematics_data=hunter2secretvalue done", "value driving_history_record=hunter2secretvalue done", "value dashcam_recording_record=hunter2secretvalue done", "value vehicle_trip_history=hunter2secretvalue done", "value vehicleTelematicsData=hunter2secretvalue done", JSON.stringify({ "vehicle_telematics_data": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value vehicle_make=acme done")).toBe("value vehicle_make=acme done");
});
