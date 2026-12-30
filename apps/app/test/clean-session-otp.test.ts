// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts session identifiers and one-time codes when cleaning a trace", () => {
  for (const line of ["value session_id=sess-abc123 done", "value otp=123456 done", "value totp=999888 done", '{"otp":"123456"}']) {
    const cleaned = clean(line);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value session_id=sess-abc123 done")).not.toContain("sess-abc123");
  expect(clean("value otp=123456 done")).not.toContain("123456");
  expect(clean("value hotpath=/tmp/x done")).toContain("/tmp/x");
});
