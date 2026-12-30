// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts debt when cleaning a trace", () => {
  for (const line of ["value total_debt=hunter2secretvalue done", "value outstanding_debt=hunter2secretvalue done", "value debt_amount=hunter2secretvalue done", "value credit_card_debt=hunter2secretvalue done", "value totalDebt=hunter2secretvalue done", JSON.stringify({ "total_debt": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value debt_currency=USD done")).toBe("value debt_currency=USD done");
});
