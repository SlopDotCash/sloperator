// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts wallet-balance when cleaning a trace", () => {
  for (const line of ["value crypto_wallet_balance=hunter2secretvalue done", "value bitcoin_balance=hunter2secretvalue done", "value ethereum_balance=hunter2secretvalue done", "value wallet_balance=hunter2secretvalue done", "value cryptoWalletBalance=hunter2secretvalue done", JSON.stringify({ "crypto_wallet_balance": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value wallet_currency=BTC done")).toBe("value wallet_currency=BTC done");
});
