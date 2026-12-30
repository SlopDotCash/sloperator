// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts channel-auth-codes when cleaning a trace", () => {
  for (const line of ["value authenticator_code=hunter2secretvalue done", "value sms_code=hunter2secretvalue done", "value email_code=hunter2secretvalue done", "value phone_code=hunter2secretvalue done", JSON.stringify({ "authenticator_code": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value authenticator_app=example done")).toBe("value authenticator_app=example done");
});
