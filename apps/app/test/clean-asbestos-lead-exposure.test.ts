// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts asbestos-lead-exposure when cleaning a trace", () => {
  for (const line of ["value asbestos_exposure_record=hunter2secretvalue done", "value lead_poisoning_record=hunter2secretvalue done", "value asbestos_claim_record=hunter2secretvalue done", "value lead_exposure_record=hunter2secretvalue done", "value asbestosExposureRecord=hunter2secretvalue done", JSON.stringify({ "asbestos_exposure_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
