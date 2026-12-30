// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts political-affiliation when cleaning a trace", () => {
  for (const line of ["value political_affiliation_record=hunter2secretvalue done", "value party_membership_record=hunter2secretvalue done", "value voting_history_record=hunter2secretvalue done", "value political_leaning_record=hunter2secretvalue done", "value politicalAffiliationRecord=hunter2secretvalue done", JSON.stringify({ "political_affiliation_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value precinct_name=acme done")).toBe("value precinct_name=acme done");
});
