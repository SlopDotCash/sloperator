// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts vaccination-record when cleaning a trace", () => {
  for (const line of ["value vaccination_record=hunter2secretvalue done", "value immunization_record=hunter2secretvalue done", "value vaccine_record=hunter2secretvalue done", "value vaccination_status=hunter2secretvalue done", "value vaccinationRecord=hunter2secretvalue done", JSON.stringify({ "vaccination_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value vaccine_manufacturer=acme done")).toBe("value vaccine_manufacturer=acme done");
});
