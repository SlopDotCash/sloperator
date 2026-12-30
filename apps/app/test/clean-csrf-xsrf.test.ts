// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts csrf-xsrf when cleaning a trace", () => {
  for (const line of ["value csrf=hunter2secretvalue done", "value xsrf=hunter2secretvalue done", "value x-csrf=hunter2secretvalue done", JSON.stringify({ "csrf": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value csrf_count=3 done")).toBe("value csrf_count=3 done");
});
