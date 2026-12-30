// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts foreclosure-record when cleaning a trace", () => {
  for (const line of ["value foreclosure_filing_record=hunter2secretvalue done", "value foreclosure_notice_record=hunter2secretvalue done", "value mortgage_default_record=hunter2secretvalue done", "value home_repossession_record=hunter2secretvalue done", "value foreclosureFilingRecord=hunter2secretvalue done", JSON.stringify({ "foreclosure_filing_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value lender_name=acme done")).toBe("value lender_name=acme done");
});
