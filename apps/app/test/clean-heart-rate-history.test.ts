// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts heart-rate-history when cleaning a trace", () => {
  for (const line of ["value heart_rate_history=hunter2secretvalue done", "value resting_heart_rate_record=hunter2secretvalue done", "value hrv_measurement_record=hunter2secretvalue done", "value ecg_recording_data=hunter2secretvalue done", "value heartRateHistory=hunter2secretvalue done", JSON.stringify({ "heart_rate_history": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value wearable_name=acme done")).toBe("value wearable_name=acme done");
});
