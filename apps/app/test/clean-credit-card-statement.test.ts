// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts credit-card-statement when cleaning a trace", () => {
  for (const line of ["value credit_card_statement_record=hunter2secretvalue done", "value credit_card_payment_record=hunter2secretvalue done", "value card_statement_amount=hunter2secretvalue done", "value minimum_payment_amount=hunter2secretvalue done", "value creditCardStatementRecord=hunter2secretvalue done", JSON.stringify({ "credit_card_statement_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value card_network=acme done")).toBe("value card_network=acme done");
});
