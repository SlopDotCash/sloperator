// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts payroll-record when cleaning a trace", () => {
  for (const line of ["value payroll_record=hunter2secretvalue done", "value payslip_amount=hunter2secretvalue done", "value pay_stub_amount=hunter2secretvalue done", "value wage_statement_amount=hunter2secretvalue done", "value payrollRecord=hunter2secretvalue done", JSON.stringify({ "payroll_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value payroll_provider=acme done")).toBe("value payroll_provider=acme done");
});
