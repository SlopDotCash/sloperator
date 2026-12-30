// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts hiv-std-status when cleaning a trace", () => {
  for (const line of ["value hiv_status=hunter2secretvalue done", "value std_test_result=hunter2secretvalue done", "value hepatitis_status=hunter2secretvalue done", "value infectious_disease_record=hunter2secretvalue done", "value hivStatus=hunter2secretvalue done", JSON.stringify({ "hiv_status": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value testing_site_name=acme done")).toBe("value testing_site_name=acme done");
});
