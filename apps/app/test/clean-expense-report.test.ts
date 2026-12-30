// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts expense-report when cleaning a trace", () => {
  for (const line of ["value expense_report=hunter2secretvalue done", "value reimbursement_amount=hunter2secretvalue done", "value travel_expense_record=hunter2secretvalue done", "value per_diem_amount=hunter2secretvalue done", "value expenseReport=hunter2secretvalue done", JSON.stringify({ "expense_report": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value expense_category=travel done")).toBe("value expense_category=travel done");
});
