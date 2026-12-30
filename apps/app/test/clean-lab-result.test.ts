// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts lab-result when cleaning a trace", () => {
  for (const line of ["value lab_result=hunter2secretvalue done", "value laboratory_result=hunter2secretvalue done", "value blood_test_result=hunter2secretvalue done", "value pathology_result=hunter2secretvalue done", "value labResult=hunter2secretvalue done", JSON.stringify({ "lab_result": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value lab_name=acme done")).toBe("value lab_name=acme done");
});
