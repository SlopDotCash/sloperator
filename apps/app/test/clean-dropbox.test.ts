// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "sl.xk9qm2zp7rt4vw8ny3bc6df1gh5jk0ls9qw2er5ty8ui3op6as7df9" + "gh2jk4lz6xc8vb0nm3qw5er7ty9ui1op3as5df7gh9jk2lz4xc6vb8nm0",
];

it("redacts Dropbox access tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("dropbox");
  }
});
