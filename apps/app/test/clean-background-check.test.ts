// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts background-check when cleaning a trace", () => {
  for (const line of ["value background_check_record=hunter2secretvalue done", "value reference_check_record=hunter2secretvalue done", "value employment_verification_record=hunter2secretvalue done", "value tenant_background_record=hunter2secretvalue done", "value backgroundCheckRecord=hunter2secretvalue done", JSON.stringify({ "background_check_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value vendor_name=acme done")).toBe("value vendor_name=acme done");
});
