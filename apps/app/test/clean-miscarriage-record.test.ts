// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts miscarriage-record when cleaning a trace", () => {
  for (const line of ["value miscarriage_record=hunter2secretvalue done", "value stillbirth_record=hunter2secretvalue done", "value pregnancy_loss_record=hunter2secretvalue done", "value ectopic_pregnancy_record=hunter2secretvalue done", "value miscarriageRecord=hunter2secretvalue done", JSON.stringify({ "miscarriage_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
