// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts immigration-status when cleaning a trace", () => {
  for (const line of ["value immigration_status=hunter2secretvalue done", "value alien_registration_number=hunter2secretvalue done", "value asylum_case_number=hunter2secretvalue done", "value refugee_status=hunter2secretvalue done", "value immigrationStatus=hunter2secretvalue done", JSON.stringify({ "immigration_status": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value immigration_office=acme done")).toBe("value immigration_office=acme done");
});
