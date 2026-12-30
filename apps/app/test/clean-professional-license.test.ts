// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts professional-license when cleaning a trace", () => {
  for (const line of ["value professional_license_number=hunter2secretvalue done", "value medical_license_number=hunter2secretvalue done", "value law_license_number=hunter2secretvalue done", "value bar_number=hunter2secretvalue done", "value professionalLicenseNumber=hunter2secretvalue done", JSON.stringify({ "professional_license_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value license_type=acme done")).toBe("value license_type=acme done");
});
