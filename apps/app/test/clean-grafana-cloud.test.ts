// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "glc_ab1cd2ef3gh4ij5kl6mn7op8qr9st0uv2wx4yz6" + "ab1cd2ef3gh4ij5kl6mn7op8qr9st0uv2wx4yz6ab==",
];

it("redacts Grafana Cloud access policy tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("grafana-cloud");
  }
});
