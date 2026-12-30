// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts investment-portfolio when cleaning a trace", () => {
  for (const line of ["value investment_portfolio=hunter2secretvalue done", "value stock_holdings=hunter2secretvalue done", "value share_portfolio_value=hunter2secretvalue done", "value dividend_amount=hunter2secretvalue done", "value investmentPortfolio=hunter2secretvalue done", JSON.stringify({ "investment_portfolio": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value portfolio_currency=USD done")).toBe("value portfolio_currency=USD done");
});
