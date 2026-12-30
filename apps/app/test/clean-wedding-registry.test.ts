// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts wedding-registry when cleaning a trace", () => {
  for (const line of ["value wedding_planning_record=hunter2secretvalue done", "value wedding_guest_list=hunter2secretvalue done", "value wedding_registry_record=hunter2secretvalue done", "value marriage_license_record=hunter2secretvalue done", "value weddingPlanningRecord=hunter2secretvalue done", JSON.stringify({ "wedding_planning_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value venue_name=acme done")).toBe("value venue_name=acme done");
});
