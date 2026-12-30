// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts domestic-violence-stalking when cleaning a trace", () => {
  for (const line of ["value domestic_violence_record=hunter2secretvalue done", "value stalking_record=hunter2secretvalue done", "value intimate_partner_violence_record=hunter2secretvalue done", "value domestic_abuse_record=hunter2secretvalue done", "value domesticViolenceRecord=hunter2secretvalue done", JSON.stringify({ "domestic_violence_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value agency_name=acme done")).toBe("value agency_name=acme done");
});
