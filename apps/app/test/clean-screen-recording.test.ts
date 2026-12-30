// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts screen-recording when cleaning a trace", () => {
  for (const line of ["value screen_recording_record=hunter2secretvalue done", "value typing_history_data=hunter2secretvalue done", "value clipboard_history_data=hunter2secretvalue done", "value screen_capture_history=hunter2secretvalue done", "value screenRecordingRecord=hunter2secretvalue done", JSON.stringify({ "screen_recording_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value app_name=acme done")).toBe("value app_name=acme done");
});
