// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts academic-transcript when cleaning a trace", () => {
  for (const line of ["value academic_transcript=hunter2secretvalue done", "value exam_score=hunter2secretvalue done", "value report_card_grades=hunter2secretvalue done", "value gpa_value=hunter2secretvalue done", "value academicTranscript=hunter2secretvalue done", JSON.stringify({ "academic_transcript": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value school_name=acme done")).toBe("value school_name=acme done");
});
