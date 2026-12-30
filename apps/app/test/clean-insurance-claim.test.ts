// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts insurance-claim when cleaning a trace", () => {
  for (const line of ["value insurance_claim_number=hunter2secretvalue done", "value claim_history=hunter2secretvalue done", "value claim_amount=hunter2secretvalue done", "value claim_adjuster_notes=hunter2secretvalue done", "value insuranceClaimNumber=hunter2secretvalue done", JSON.stringify({ "insurance_claim_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value claim_type=auto done")).toBe("value claim_type=auto done");
});
