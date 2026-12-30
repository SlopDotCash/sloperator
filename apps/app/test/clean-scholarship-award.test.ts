// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts scholarship-award when cleaning a trace", () => {
  for (const line of ["value scholarship_award_amount=hunter2secretvalue done", "value financial_aid_award_record=hunter2secretvalue done", "value grant_award_record=hunter2secretvalue done", "value bursary_award_record=hunter2secretvalue done", "value scholarshipAwardAmount=hunter2secretvalue done", JSON.stringify({ "scholarship_award_amount": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value school_name=acme done")).toBe("value school_name=acme done");
});
