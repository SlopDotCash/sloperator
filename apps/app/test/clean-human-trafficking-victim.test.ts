// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts human-trafficking-victim when cleaning a trace", () => {
  for (const line of ["value human_trafficking_record=hunter2secretvalue done", "value trafficking_victim_record=hunter2secretvalue done", "value trafficking_case_record=hunter2secretvalue done", "value forced_labor_record=hunter2secretvalue done", "value humanTraffickingRecord=hunter2secretvalue done", JSON.stringify({ "human_trafficking_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
