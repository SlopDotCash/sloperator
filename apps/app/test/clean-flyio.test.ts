// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "FlyV1 fm1_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o" + "5p6q7r8s9t0u1v2w3x4y5z6a7b8c9d0e1f2g3h4",
];

it("redacts Fly.io tokens when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("flyio");
  }
});
