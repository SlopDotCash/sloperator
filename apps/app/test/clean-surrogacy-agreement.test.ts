// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts surrogacy-agreement when cleaning a trace", () => {
  for (const line of ["value surrogacy_agreement_record=hunter2secretvalue done", "value gestational_carrier_record=hunter2secretvalue done", "value intended_parent_record=hunter2secretvalue done", "value embryo_transfer_record=hunter2secretvalue done", "value surrogacyAgreementRecord=hunter2secretvalue done", JSON.stringify({ "surrogacy_agreement_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
