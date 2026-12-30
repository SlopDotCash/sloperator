// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts bearer-links when cleaning a trace", () => {
  for (const line of ["value reset_link=hunter2secretvalue done", "value login_link=hunter2secretvalue done", "value activation_link=hunter2secretvalue done", "value invite_link=hunter2secretvalue done", "value sign_in_link=hunter2secretvalue done", JSON.stringify({ "reset_link": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value reset_count=3 done")).toBe("value reset_count=3 done");
});
