// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts voice-recording when cleaning a trace", () => {
  for (const line of ["value voice_recording_record=hunter2secretvalue done", "value audio_recording_transcript=hunter2secretvalue done", "value call_recording_transcript=hunter2secretvalue done", "value meeting_recording_transcript=hunter2secretvalue done", "value voiceRecordingRecord=hunter2secretvalue done", JSON.stringify({ "voice_recording_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value meeting_name=acme done")).toBe("value meeting_name=acme done");
});
