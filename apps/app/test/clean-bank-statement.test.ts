// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts bank-statement when cleaning a trace", () => {
  for (const line of ["value bank_statement_record=hunter2secretvalue done", "value bank_transaction_history=hunter2secretvalue done", "value deposit_history_record=hunter2secretvalue done", "value withdrawal_history_record=hunter2secretvalue done", "value bankStatementRecord=hunter2secretvalue done", JSON.stringify({ "bank_statement_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value bank_name=acme done")).toBe("value bank_name=acme done");
});
