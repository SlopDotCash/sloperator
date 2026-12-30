// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts arrest-probation when cleaning a trace", () => {
  for (const line of ["value arrest_record=hunter2secretvalue done", "value police_record=hunter2secretvalue done", "value probation_record=hunter2secretvalue done", "value parole_status=hunter2secretvalue done", "value arrestRecord=hunter2secretvalue done", JSON.stringify({ "arrest_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value precinct_name=acme done")).toBe("value precinct_name=acme done");
});
