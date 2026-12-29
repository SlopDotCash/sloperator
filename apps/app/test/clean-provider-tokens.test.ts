// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "dop_v1_" + "a1b2c3d4e5f6".repeat(5) + "a1b2",
  "sbp_" + "0123456789abcdef".repeat(2) + "01234567",
  "sb_secret_" + "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6",
];

it("redacts digitalocean and supabase tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`key is ${token} ok`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).not.toEqual([]);
  }
});
