// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts marriage-counseling when cleaning a trace", () => {
  for (const line of ["value marriage_counseling_record=hunter2secretvalue done", "value couples_therapy_record=hunter2secretvalue done", "value premarital_counseling_record=hunter2secretvalue done", "value grief_counseling_record=hunter2secretvalue done", "value marriageCounselingRecord=hunter2secretvalue done", JSON.stringify({ "marriage_counseling_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
