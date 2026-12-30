// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts bank-routing-identifiers when cleaning a trace", () => {
  for (const line of ["value iban=hunter2secretvalue done", "value routing_number=hunter2secretvalue done", "value sort_code=hunter2secretvalue done", "value swift_code=hunter2secretvalue done", JSON.stringify({ "iban": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value bank_country=DE done")).toBe("value bank_country=DE done");
});
