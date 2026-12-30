// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts pacemaker-device when cleaning a trace", () => {
  for (const line of ["value pacemaker_implant_record=hunter2secretvalue done", "value defibrillator_implant_record=hunter2secretvalue done", "value cardiac_device_record=hunter2secretvalue done", "value neurostimulator_record=hunter2secretvalue done", "value pacemakerImplantRecord=hunter2secretvalue done", JSON.stringify({ "pacemaker_implant_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
