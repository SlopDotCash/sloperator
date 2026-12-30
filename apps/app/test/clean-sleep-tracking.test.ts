// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts sleep-tracking when cleaning a trace", () => {
  for (const line of ["value sleep_tracking_data=hunter2secretvalue done", "value sleep_stage_history=hunter2secretvalue done", "value sleep_duration_record=hunter2secretvalue done", "value rem_sleep_record=hunter2secretvalue done", "value sleepTrackingData=hunter2secretvalue done", JSON.stringify({ "sleep_tracking_data": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value sleep_device_name=acme done")).toBe("value sleep_device_name=acme done");
});
