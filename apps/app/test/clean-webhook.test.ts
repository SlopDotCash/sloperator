// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const hooks = [
  "https://hooks.slack.com/services/" + "T0123ABCD/B0123EFGH/abcdefghijklmnopqrstuvwx",
  "https://discord.com/api/webhooks/" + "123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd",
  "https://hooks.zapier.com/hooks/catch/" + "1234567/abcdefg/",
];

it("redacts an incoming webhook url whole when cleaning a trace", () => {
  for (const hook of hooks) {
    const cleaned = clean(`curl ${hook} done`);
    expect(cleaned).not.toContain("abcdefghijklmnopqrstuvwx");
    expect(cleaned).not.toContain("AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd");
    expect(cleaned).not.toContain("abcdefg");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(hook)).toContain("webhook");
  }
});
