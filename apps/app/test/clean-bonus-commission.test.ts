// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts bonus-commission when cleaning a trace", () => {
  for (const line of ["value bonus_amount_record=hunter2secretvalue done", "value commission_amount_record=hunter2secretvalue done", "value equity_grant_record=hunter2secretvalue done", "value stock_option_grant_record=hunter2secretvalue done", "value bonusAmountRecord=hunter2secretvalue done", JSON.stringify({ "bonus_amount_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value employer_name=acme done")).toBe("value employer_name=acme done");
});
