// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts auth-value when cleaning a trace", () => {
  for (const line of ["value auth_value=hunter2secretvalue done", "value auth_hex=hunter2secretvalue done", JSON.stringify({ "auth_value": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value author=ada done")).toBe("value author=ada done");
});
