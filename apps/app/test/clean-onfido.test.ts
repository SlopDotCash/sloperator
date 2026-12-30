// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "api_live.abcdefghijk" + "lmnopqrstuvwxyzabcdef",
  "api_sandbox.fedcbazyxw" + "vutsrqponmlkjihgfedcba",
];

it("redacts Onfido API tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("onfido");
  }
});
