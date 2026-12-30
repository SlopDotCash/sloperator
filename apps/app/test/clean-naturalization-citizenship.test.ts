// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts naturalization-citizenship when cleaning a trace", () => {
  for (const line of ["value naturalization_record=hunter2secretvalue done", "value citizenship_application_record=hunter2secretvalue done", "value naturalization_ceremony_record=hunter2secretvalue done", "value oath_of_allegiance_record=hunter2secretvalue done", "value naturalizationRecord=hunter2secretvalue done", JSON.stringify({ "naturalization_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
