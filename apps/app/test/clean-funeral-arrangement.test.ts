// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts funeral-arrangement when cleaning a trace", () => {
  for (const line of ["value funeral_arrangement_record=hunter2secretvalue done", "value burial_record=hunter2secretvalue done", "value cremation_record=hunter2secretvalue done", "value obituary_draft_record=hunter2secretvalue done", "value funeralArrangementRecord=hunter2secretvalue done", JSON.stringify({ "funeral_arrangement_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value cemetery_name=acme done")).toBe("value cemetery_name=acme done");
});
