// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts credit-score when cleaning a trace", () => {
  for (const line of ["value credit_score=hunter2secretvalue done", "value fico_score=hunter2secretvalue done", "value credit_score_value=hunter2secretvalue done", "value creditScore=hunter2secretvalue done", JSON.stringify({ "credit_score": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value credit_bureau=experian done")).toBe("value credit_bureau=experian done");
});
