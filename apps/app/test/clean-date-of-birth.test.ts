// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts date-of-birth when cleaning a trace", () => {
  for (const line of ["value date_of_birth=hunter2secretvalue done", "value birth_date=hunter2secretvalue done", "value dob=hunter2secretvalue done", "value birthdate=hunter2secretvalue done", JSON.stringify({ "date_of_birth": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value birth_year=1990 done")).toBe("value birth_year=1990 done");
});
