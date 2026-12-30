// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts landlord-tenant-dispute when cleaning a trace", () => {
  for (const line of ["value landlord_tenant_dispute_record=hunter2secretvalue done", "value security_deposit_dispute_record=hunter2secretvalue done", "value rental_dispute_record=hunter2secretvalue done", "value tenant_complaint_record=hunter2secretvalue done", "value landlordTenantDisputeRecord=hunter2secretvalue done", JSON.stringify({ "landlord_tenant_dispute_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
