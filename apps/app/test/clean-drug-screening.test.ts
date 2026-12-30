// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts drug-screening when cleaning a trace", () => {
  for (const line of ["value drug_screening_result_record=hunter2secretvalue done", "value urine_drug_screen_record=hunter2secretvalue done", "value hair_follicle_test_record=hunter2secretvalue done", "value breath_alcohol_test_record=hunter2secretvalue done", "value drugScreeningResultRecord=hunter2secretvalue done", JSON.stringify({ "drug_screening_result_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value lab_name=acme done")).toBe("value lab_name=acme done");
});
