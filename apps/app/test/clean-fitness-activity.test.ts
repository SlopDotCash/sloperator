// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts fitness-activity when cleaning a trace", () => {
  for (const line of ["value workout_history_record=hunter2secretvalue done", "value exercise_log_record=hunter2secretvalue done", "value active_minutes_record=hunter2secretvalue done", "value fitness_activity_history=hunter2secretvalue done", "value workoutHistoryRecord=hunter2secretvalue done", JSON.stringify({ "workout_history_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value app_name=acme done")).toBe("value app_name=acme done");
});
