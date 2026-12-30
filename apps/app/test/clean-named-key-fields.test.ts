// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts named-key-fields when cleaning a trace", () => {
  for (const line of ["value signing_key=hunter2secretvalue done", "value encryption_key=hunter2secretvalue done", "value master_key=hunter2secretvalue done", "value shared_key=hunter2secretvalue done", "value hmac_key=hunter2secretvalue done", "value symmetric_key=hunter2secretvalue done", "value preshared_key=hunter2secretvalue done", JSON.stringify({ "signing_key": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value public_key=abc123 done")).toBe("value public_key=abc123 done");
});
