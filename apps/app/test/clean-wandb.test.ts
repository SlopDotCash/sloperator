// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "wandb_v1_ab1cd2ef3gh4ij5kl6mn7op8qr9st0uv2w" + "x4yz6ab1cd2ef3gh4ij5kl6mn7op8qr9st0uv2wx4yz",
];

it("redacts Weights & Biases API keys when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("wandb");
  }
});
