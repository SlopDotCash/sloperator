// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts firearm-license when cleaning a trace", () => {
  for (const line of ["value firearm_license_number=hunter2secretvalue done", "value gun_license_number=hunter2secretvalue done", "value firearm_serial_number=hunter2secretvalue done", "value concealed_carry_permit_number=hunter2secretvalue done", "value firearmLicenseNumber=hunter2secretvalue done", JSON.stringify({ "firearm_license_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value firearm_type=acme done")).toBe("value firearm_type=acme done");
});
