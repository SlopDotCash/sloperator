// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts passcodes when cleaning a trace", () => {
  for (const line of ["value passcode=999888 done", "value user_passcode=hunter2 done", '{"passcode":"999888"}']) {
    const cleaned = clean(line);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value passcode=999888 done")).not.toContain("999888");
});
