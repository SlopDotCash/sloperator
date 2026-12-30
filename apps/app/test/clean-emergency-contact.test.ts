// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts emergency-contact when cleaning a trace", () => {
  for (const line of ["value emergency_contact_number=hunter2secretvalue done", "value emergency_contact_phone=hunter2secretvalue done", "value next_of_kin_number=hunter2secretvalue done", "value next_of_kin_name=hunter2secretvalue done", "value emergencyContactNumber=hunter2secretvalue done", JSON.stringify({ "emergency_contact_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value emergency_contact_relation=spouse done")).toBe("value emergency_contact_relation=spouse done");
});
