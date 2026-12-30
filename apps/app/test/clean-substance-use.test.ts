// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts substance-use when cleaning a trace", () => {
  for (const line of ["value substance_use_record=hunter2secretvalue done", "value addiction_treatment_record=hunter2secretvalue done", "value drug_test_result=hunter2secretvalue done", "value alcohol_use_history=hunter2secretvalue done", "value substanceUseRecord=hunter2secretvalue done", JSON.stringify({ "substance_use_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value treatment_center_name=acme done")).toBe("value treatment_center_name=acme done");
});
