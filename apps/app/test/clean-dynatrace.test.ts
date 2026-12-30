// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "dt0c01.xk9qm2zp7rt4vw8ny3bc6df1.gh5jk0ls9qw2er5t" + "y8ui3op6as7df9gh2jk4lz6xc8vb0nm3qw5er7ty9ui1op3a",
];

it("redacts Dynatrace API tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("dynatrace");
  }
});
