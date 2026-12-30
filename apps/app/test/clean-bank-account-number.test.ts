// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts bank-account-number when cleaning a trace", () => {
  for (const line of ["value bank_account=hunter2secretvalue done", "value bank_account_number=hunter2secretvalue done", "value checking_account_number=hunter2secretvalue done", "value savings_account=hunter2secretvalue done", JSON.stringify({ "bank_account": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value bank_name=example done")).toBe("value bank_name=example done");
});
