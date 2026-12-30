// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts calendar-event when cleaning a trace", () => {
  for (const line of ["value calendar_event_record=hunter2secretvalue done", "value meeting_invite_record=hunter2secretvalue done", "value appointment_history_record=hunter2secretvalue done", "value reminder_list_record=hunter2secretvalue done", "value calendarEventRecord=hunter2secretvalue done", JSON.stringify({ "calendar_event_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value calendar_name=acme done")).toBe("value calendar_name=acme done");
});
