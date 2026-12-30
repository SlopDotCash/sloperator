// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts polygraph-examination when cleaning a trace", () => {
  for (const line of ["value polygraph_examination_record=hunter2secretvalue done", "value lie_detector_test_record=hunter2secretvalue done", "value polygraph_result_record=hunter2secretvalue done", "value voice_stress_analysis_record=hunter2secretvalue done", "value polygraphExaminationRecord=hunter2secretvalue done", JSON.stringify({ "polygraph_examination_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value examiner_name=acme done")).toBe("value examiner_name=acme done");
});
