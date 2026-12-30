// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts income when cleaning a trace", () => {
  for (const line of ["value annual_income=hunter2secretvalue done", "value monthly_income=hunter2secretvalue done", "value household_income=hunter2secretvalue done", "value gross_income=hunter2secretvalue done", "value annualIncome=hunter2secretvalue done", JSON.stringify({ "annual_income": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value income_currency=USD done")).toBe("value income_currency=USD done");
});
