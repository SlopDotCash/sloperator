// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts passkey when cleaning a trace", () => {
  for (const line of ["value passkey=hunter2secretvalue done", "value passkeys=hunter2secretvalue done", "value user_passkey=hunter2secretvalue done", JSON.stringify({ "passkey": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value passkey_count=3 done")).toBe("value passkey_count=3 done");
});
