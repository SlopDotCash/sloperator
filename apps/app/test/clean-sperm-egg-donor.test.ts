// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts sperm-egg-donor when cleaning a trace", () => {
  for (const line of ["value sperm_donor_record=hunter2secretvalue done", "value egg_donor_record=hunter2secretvalue done", "value gamete_donor_record=hunter2secretvalue done", "value donor_conception_record=hunter2secretvalue done", "value spermDonorRecord=hunter2secretvalue done", JSON.stringify({ "sperm_donor_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
