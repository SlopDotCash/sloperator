// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts prison-parole when cleaning a trace", () => {
  for (const line of ["value prison_inmate_record=hunter2secretvalue done", "value parole_hearing_record=hunter2secretvalue done", "value incarceration_record=hunter2secretvalue done", "value parole_supervision_record=hunter2secretvalue done", "value prisonInmateRecord=hunter2secretvalue done", JSON.stringify({ "prison_inmate_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
