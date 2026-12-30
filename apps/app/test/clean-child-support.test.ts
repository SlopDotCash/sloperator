// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts child-support when cleaning a trace", () => {
  for (const line of ["value child_support_amount=hunter2secretvalue done", "value child_support_payment_record=hunter2secretvalue done", "value alimony_payment_amount=hunter2secretvalue done", "value spousal_support_record=hunter2secretvalue done", "value childSupportAmount=hunter2secretvalue done", JSON.stringify({ "child_support_amount": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
