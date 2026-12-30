// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts deportation-removal-order when cleaning a trace", () => {
  for (const line of ["value deportation_record=hunter2secretvalue done", "value removal_order_record=hunter2secretvalue done", "value deportation_hearing_record=hunter2secretvalue done", "value voluntary_departure_record=hunter2secretvalue done", "value deportationRecord=hunter2secretvalue done", JSON.stringify({ "deportation_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
