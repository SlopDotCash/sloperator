// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts pension-number when cleaning a trace", () => {
  for (const line of ["value pension_account_number=hunter2secretvalue done", "value pension_number=hunter2secretvalue done", "value superannuation_number=hunter2secretvalue done", "value provident_fund_number=hunter2secretvalue done", "value pensionAccountNumber=hunter2secretvalue done", JSON.stringify({ "pension_account_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value pension_provider=acme done")).toBe("value pension_provider=acme done");
});
