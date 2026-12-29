// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "shpat_" + "0123456789abcdef".repeat(2),
  "shpca_" + "0123456789abcdef".repeat(2),
  "shppa_" + "0123456789abcdef".repeat(2),
  "shpss_" + "0123456789abcdef".repeat(2),
];

it("redacts shopify tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`key is ${token} ok`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).not.toEqual([]);
  }
});
