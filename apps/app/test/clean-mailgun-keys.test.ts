// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const keys = ["key-", "pubkey-", "privkey-"].map((prefix) => prefix + "0123456789abcdef".repeat(2));

it("redacts mailgun keys when cleaning a trace", () => {
  for (const key of keys) {
    const cleaned = clean(`key is ${key} ok`);
    expect(cleaned).not.toContain(key);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(key)).not.toEqual([]);
  }
});
