// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";
const tokens = [
  "prv_prod_"+"x".repeat(32),
  "prv_test_"+"x".repeat(32),
  "prod_events_"+"x".repeat(32),
  "prod_integrity_"+"x".repeat(32),
];
it("redacts wompi private keys when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`key is ${token} ok`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).not.toEqual([]);
  }
});
