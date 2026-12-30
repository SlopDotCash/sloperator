// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts brokerage-account when cleaning a trace", () => {
  for (const line of ["value brokerage_account_number=hunter2secretvalue done", "value investment_account_number=hunter2secretvalue done", "value retirement_account_number=hunter2secretvalue done", "value pension_account_number=hunter2secretvalue done", "value brokerageAccountNumber=hunter2secretvalue done", JSON.stringify({ "brokerage_account_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value brokerage_name=acme done")).toBe("value brokerage_name=acme done");
});
