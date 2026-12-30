// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts religious-affiliation when cleaning a trace", () => {
  for (const line of ["value religious_affiliation_record=hunter2secretvalue done", "value church_membership_record=hunter2secretvalue done", "value tithing_record=hunter2secretvalue done", "value prayer_request_record=hunter2secretvalue done", "value religiousAffiliationRecord=hunter2secretvalue done", JSON.stringify({ "religious_affiliation_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value congregation_name=acme done")).toBe("value congregation_name=acme done");
});
