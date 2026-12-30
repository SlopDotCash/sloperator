// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts vision-record when cleaning a trace", () => {
  for (const line of ["value eye_exam_record=hunter2secretvalue done", "value vision_prescription_record=hunter2secretvalue done", "value optometry_record=hunter2secretvalue done", "value contact_lens_prescription=hunter2secretvalue done", "value eyeExamRecord=hunter2secretvalue done", JSON.stringify({ "eye_exam_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value optometrist_name=acme done")).toBe("value optometrist_name=acme done");
});
