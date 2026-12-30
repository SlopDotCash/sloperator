// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts glucose-level when cleaning a trace", () => {
  for (const line of ["value glucose_level_record=hunter2secretvalue done", "value blood_sugar_record=hunter2secretvalue done", "value a1c_value_record=hunter2secretvalue done", "value continuous_glucose_data=hunter2secretvalue done", "value glucoseLevelRecord=hunter2secretvalue done", JSON.stringify({ "glucose_level_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value glucose_unit=mgdl done")).toBe("value glucose_unit=mgdl done");
});
