// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts dialysis-record when cleaning a trace", () => {
  for (const line of ["value dialysis_session_record=hunter2secretvalue done", "value kidney_dialysis_record=hunter2secretvalue done", "value hemodialysis_record=hunter2secretvalue done", "value peritoneal_dialysis_record=hunter2secretvalue done", "value dialysisSessionRecord=hunter2secretvalue done", JSON.stringify({ "dialysis_session_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
