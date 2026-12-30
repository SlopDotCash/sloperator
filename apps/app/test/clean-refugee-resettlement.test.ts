// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts refugee-resettlement when cleaning a trace", () => {
  for (const line of ["value refugee_resettlement_record=hunter2secretvalue done", "value refugee_status_record=hunter2secretvalue done", "value resettlement_case_record=hunter2secretvalue done", "value displaced_person_record=hunter2secretvalue done", "value refugeeResettlementRecord=hunter2secretvalue done", JSON.stringify({ "refugee_resettlement_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
