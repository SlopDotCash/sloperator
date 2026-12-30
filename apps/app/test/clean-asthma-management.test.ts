// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts asthma-management when cleaning a trace", () => {
  for (const line of ["value asthma_management_record=hunter2secretvalue done", "value spirometry_record=hunter2secretvalue done", "value copd_management_record=hunter2secretvalue done", "value inhaler_use_record=hunter2secretvalue done", "value asthmaManagementRecord=hunter2secretvalue done", JSON.stringify({ "asthma_management_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
