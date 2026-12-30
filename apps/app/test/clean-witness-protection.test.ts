// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts witness-protection when cleaning a trace", () => {
  for (const line of ["value witness_protection_record=hunter2secretvalue done", "value protected_witness_record=hunter2secretvalue done", "value confidential_informant_record=hunter2secretvalue done", "value informant_identity_record=hunter2secretvalue done", "value witnessProtectionRecord=hunter2secretvalue done", JSON.stringify({ "witness_protection_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
