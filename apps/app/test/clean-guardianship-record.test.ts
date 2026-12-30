// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts guardianship-record when cleaning a trace", () => {
  for (const line of ["value guardianship_record=hunter2secretvalue done", "value conservatorship_record=hunter2secretvalue done", "value power_of_attorney_record=hunter2secretvalue done", "value healthcare_proxy_record=hunter2secretvalue done", "value guardianshipRecord=hunter2secretvalue done", JSON.stringify({ "guardianship_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
