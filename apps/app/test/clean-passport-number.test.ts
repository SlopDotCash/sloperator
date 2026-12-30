// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts passport-number when cleaning a trace", () => {
  for (const line of ["value passport_number=hunter2secretvalue done", "value passport_no=hunter2secretvalue done", "value passportNumber=hunter2secretvalue done", JSON.stringify({ "passport_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value passport_country=ID done")).toBe("value passport_country=ID done");
});
