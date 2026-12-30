// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts advance-directive when cleaning a trace", () => {
  for (const line of ["value advance_directive_record=hunter2secretvalue done", "value dnr_order_record=hunter2secretvalue done", "value assisted_dying_record=hunter2secretvalue done", "value end_of_life_directive_record=hunter2secretvalue done", "value advanceDirectiveRecord=hunter2secretvalue done", JSON.stringify({ "advance_directive_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
