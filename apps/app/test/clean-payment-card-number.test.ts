// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts payment-card-number when cleaning a trace", () => {
  for (const line of ["value card_number=hunter2secretvalue done", "value credit_card_number=hunter2secretvalue done", "value credit_card=hunter2secretvalue done", "value cc_number=hunter2secretvalue done", JSON.stringify({ "card_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value card_count=3 done")).toBe("value card_count=3 done");
});
