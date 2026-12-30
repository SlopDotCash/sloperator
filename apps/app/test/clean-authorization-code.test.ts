// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts authorization-code when cleaning a trace", () => {
  for (const line of ["value authorization_code=hunter2secretvalue done", "value authorizationCode=hunter2secretvalue done", JSON.stringify({ "authorization_code": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value authorization_type=code done")).toBe("value authorization_type=code done");
});
