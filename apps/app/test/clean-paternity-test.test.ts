// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts paternity-test when cleaning a trace", () => {
  for (const line of ["value paternity_test_record=hunter2secretvalue done", "value maternity_test_record=hunter2secretvalue done", "value kinship_test_record=hunter2secretvalue done", "value parentage_test_record=hunter2secretvalue done", "value paternityTestRecord=hunter2secretvalue done", JSON.stringify({ "paternity_test_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value lab_name=acme done")).toBe("value lab_name=acme done");
});
