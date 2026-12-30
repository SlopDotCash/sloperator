// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts clinical-trial-participation when cleaning a trace", () => {
  for (const line of ["value clinical_trial_participation_record=hunter2secretvalue done", "value research_study_participant_record=hunter2secretvalue done", "value informed_consent_record=hunter2secretvalue done", "value biobank_specimen_record=hunter2secretvalue done", "value clinicalTrialParticipationRecord=hunter2secretvalue done", JSON.stringify({ "clinical_trial_participation_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value study_name=acme done")).toBe("value study_name=acme done");
});
