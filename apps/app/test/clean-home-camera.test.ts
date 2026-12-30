// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts home-camera when cleaning a trace", () => {
  for (const line of ["value home_camera_recording=hunter2secretvalue done", "value doorbell_recording_record=hunter2secretvalue done", "value security_camera_footage=hunter2secretvalue done", "value indoor_camera_recording=hunter2secretvalue done", "value homeCameraRecording=hunter2secretvalue done", JSON.stringify({ "home_camera_recording": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value camera_name=acme done")).toBe("value camera_name=acme done");
});
