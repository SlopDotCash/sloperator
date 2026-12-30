// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts workers-compensation when cleaning a trace", () => {
  for (const line of ["value workers_compensation_claim_record=hunter2secretvalue done", "value workplace_injury_report_record=hunter2secretvalue done", "value occupational_illness_record=hunter2secretvalue done", "value return_to_work_record=hunter2secretvalue done", "value workersCompensationClaimRecord=hunter2secretvalue done", JSON.stringify({ "workers_compensation_claim_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value employer_name=acme done")).toBe("value employer_name=acme done");
});
