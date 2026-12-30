// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts legal-name-change when cleaning a trace", () => {
  for (const line of ["value legal_name_change_record=hunter2secretvalue done", "value gender_marker_change_record=hunter2secretvalue done", "value birth_certificate_amendment_record=hunter2secretvalue done", "value name_change_petition_record=hunter2secretvalue done", "value legalNameChangeRecord=hunter2secretvalue done", JSON.stringify({ "legal_name_change_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
