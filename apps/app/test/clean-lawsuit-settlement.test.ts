// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts lawsuit-settlement when cleaning a trace", () => {
  for (const line of ["value lawsuit_filing_record=hunter2secretvalue done", "value settlement_agreement_record=hunter2secretvalue done", "value civil_case_record=hunter2secretvalue done", "value small_claims_record=hunter2secretvalue done", "value lawsuitFilingRecord=hunter2secretvalue done", JSON.stringify({ "lawsuit_filing_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
