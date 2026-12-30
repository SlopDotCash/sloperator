// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts adoption-record when cleaning a trace", () => {
  for (const line of ["value adoption_record=hunter2secretvalue done", "value foster_care_record=hunter2secretvalue done", "value birth_parent_record=hunter2secretvalue done", "value adoptive_parent_record=hunter2secretvalue done", "value adoptionRecord=hunter2secretvalue done", JSON.stringify({ "adoption_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value caseworker_name=acme done")).toBe("value caseworker_name=acme done");
});
