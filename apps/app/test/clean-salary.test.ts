// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts salary when cleaning a trace", () => {
  for (const line of ["value salary=hunter2secretvalue done", "value annual_salary=hunter2secretvalue done", "value monthly_salary=hunter2secretvalue done", "value salary_amount=hunter2secretvalue done", "value salary=hunter2secretvalue done", JSON.stringify({ "salary": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value salary_currency=USD done")).toBe("value salary_currency=USD done");
});
