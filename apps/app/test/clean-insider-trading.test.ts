// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts insider-trading when cleaning a trace", () => {
  for (const line of ["value insider_trading_record=hunter2secretvalue done", "value insider_trade_report_record=hunter2secretvalue done", "value stock_trade_preclearance_record=hunter2secretvalue done", "value material_nonpublic_information_record=hunter2secretvalue done", "value insiderTradingRecord=hunter2secretvalue done", JSON.stringify({ "insider_trading_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
