// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts tax-return when cleaning a trace", () => {
  for (const line of ["value tax_return=hunter2secretvalue done", "value tax_refund_amount=hunter2secretvalue done", "value tax_withholding_amount=hunter2secretvalue done", "value taxable_income=hunter2secretvalue done", "value taxReturn=hunter2secretvalue done", JSON.stringify({ "tax_return": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value tax_year=2025 done")).toBe("value tax_year=2025 done");
});
