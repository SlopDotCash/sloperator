// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts two-factor-code when cleaning a trace", () => {
  for (const line of ["value two_factor_code=hunter2secretvalue done", "value 2fa_code=hunter2secretvalue done", "value twoFactorCode=hunter2secretvalue done", JSON.stringify({ "two_factor_code": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value two_factor_enabled=true done")).toBe("value two_factor_enabled=true done");
});
