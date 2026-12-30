// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts patent-application when cleaning a trace", () => {
  for (const line of ["value patent_application_record=hunter2secretvalue done", "value trademark_application_record=hunter2secretvalue done", "value copyright_registration_record=hunter2secretvalue done", "value invention_disclosure_record=hunter2secretvalue done", "value patentApplicationRecord=hunter2secretvalue done", JSON.stringify({ "patent_application_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value office_name=acme done")).toBe("value office_name=acme done");
});
