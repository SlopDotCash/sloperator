// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts loan-account when cleaning a trace", () => {
  for (const line of ["value loan_account_number=hunter2secretvalue done", "value mortgage_account_number=hunter2secretvalue done", "value auto_loan_number=hunter2secretvalue done", "value personal_loan_number=hunter2secretvalue done", "value loanAccountNumber=hunter2secretvalue done", JSON.stringify({ "loan_account_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value loan_type=acme done")).toBe("value loan_type=acme done");
});
