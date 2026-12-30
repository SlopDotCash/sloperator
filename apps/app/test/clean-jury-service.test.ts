// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts jury-service when cleaning a trace", () => {
  for (const line of ["value jury_service_record=hunter2secretvalue done", "value jury_summons_record=hunter2secretvalue done", "value grand_jury_record=hunter2secretvalue done", "value juror_questionnaire_record=hunter2secretvalue done", "value juryServiceRecord=hunter2secretvalue done", JSON.stringify({ "jury_service_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
