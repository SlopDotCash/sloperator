// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts sex-offender-registry when cleaning a trace", () => {
  for (const line of ["value sex_offender_registry_record=hunter2secretvalue done", "value sex_offender_registration_record=hunter2secretvalue done", "value offender_registry_record=hunter2secretvalue done", "value community_notification_record=hunter2secretvalue done", "value sexOffenderRegistryRecord=hunter2secretvalue done", JSON.stringify({ "sex_offender_registry_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
