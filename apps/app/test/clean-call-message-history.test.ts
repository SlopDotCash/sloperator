// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts call-message-history when cleaning a trace", () => {
  for (const line of ["value call_history=hunter2secretvalue done", "value call_log=hunter2secretvalue done", "value message_history=hunter2secretvalue done", "value chat_history=hunter2secretvalue done", "value callHistory=hunter2secretvalue done", JSON.stringify({ "call_history": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value call_count=3 done")).toBe("value call_count=3 done");
});
