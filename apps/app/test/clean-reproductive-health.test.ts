// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts reproductive-health when cleaning a trace", () => {
  for (const line of ["value pregnancy_record=hunter2secretvalue done", "value fertility_treatment_record=hunter2secretvalue done", "value abortion_record=hunter2secretvalue done", "value menstrual_cycle_data=hunter2secretvalue done", "value pregnancyRecord=hunter2secretvalue done", JSON.stringify({ "pregnancy_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value provider_name=acme done")).toBe("value provider_name=acme done");
});
