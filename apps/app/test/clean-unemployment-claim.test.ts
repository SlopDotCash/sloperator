// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts unemployment-claim when cleaning a trace", () => {
  for (const line of ["value unemployment_claim_record=hunter2secretvalue done", "value unemployment_benefit_record=hunter2secretvalue done", "value job_search_log_record=hunter2secretvalue done", "value reemployment_assistance_record=hunter2secretvalue done", "value unemploymentClaimRecord=hunter2secretvalue done", JSON.stringify({ "unemployment_claim_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
