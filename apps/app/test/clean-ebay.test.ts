// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "v^1.1#i^1#f^0#p^3#r^1#t^ab1" + "cd2ef3gh4ij5kl6mn7op8qr9st0",
];

it("redacts eBay OAuth tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("ebay");
  }
});
