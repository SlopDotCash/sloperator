// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts disability when cleaning a trace", () => {
  for (const line of ["value disability_status=hunter2secretvalue done", "value disability_record=hunter2secretvalue done", "value disability_claim_number=hunter2secretvalue done", "value disability_benefit_amount=hunter2secretvalue done", "value disabilityStatus=hunter2secretvalue done", JSON.stringify({ "disability_status": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value program_name=acme done")).toBe("value program_name=acme done");
});
