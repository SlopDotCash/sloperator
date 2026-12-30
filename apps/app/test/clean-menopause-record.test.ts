// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts menopause-record when cleaning a trace", () => {
  for (const line of ["value menopause_symptom_record=hunter2secretvalue done", "value hot_flash_record=hunter2secretvalue done", "value hormone_therapy_record=hunter2secretvalue done", "value perimenopause_record=hunter2secretvalue done", "value menopauseSymptomRecord=hunter2secretvalue done", JSON.stringify({ "menopause_symptom_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
