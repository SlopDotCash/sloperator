// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts autism-evaluation when cleaning a trace", () => {
  for (const line of ["value autism_evaluation_record=hunter2secretvalue done", "value adhd_evaluation_record=hunter2secretvalue done", "value developmental_assessment_record=hunter2secretvalue done", "value learning_disability_evaluation_record=hunter2secretvalue done", "value autismEvaluationRecord=hunter2secretvalue done", JSON.stringify({ "autism_evaluation_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
