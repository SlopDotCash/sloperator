// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts subscription-billing when cleaning a trace", () => {
  for (const line of ["value subscription_billing_record=hunter2secretvalue done", "value recurring_payment_record=hunter2secretvalue done", "value subscription_payment_amount=hunter2secretvalue done", "value billing_history_record=hunter2secretvalue done", "value subscriptionBillingRecord=hunter2secretvalue done", JSON.stringify({ "subscription_billing_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value service_name=acme done")).toBe("value service_name=acme done");
});
