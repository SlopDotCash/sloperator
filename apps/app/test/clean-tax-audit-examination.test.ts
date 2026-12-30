// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts tax-audit-examination when cleaning a trace", () => {
  for (const line of ["value tax_audit_record=hunter2secretvalue done", "value irs_examination_record=hunter2secretvalue done", "value tax_examination_record=hunter2secretvalue done", "value audit_notice_record=hunter2secretvalue done", "value taxAuditRecord=hunter2secretvalue done", JSON.stringify({ "tax_audit_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
