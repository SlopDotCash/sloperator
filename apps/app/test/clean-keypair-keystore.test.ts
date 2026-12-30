// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts keypair-keystore when cleaning a trace", () => {
  for (const line of ["value keypair=hunter2secretvalue done", "value keystore=hunter2secretvalue done", "value wallet_keypair=hunter2secretvalue done", JSON.stringify({ "keypair": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value keyboard=us done")).toBe("value keyboard=us done");
});
