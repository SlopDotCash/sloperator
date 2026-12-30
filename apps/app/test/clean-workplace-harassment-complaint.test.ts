// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts workplace-harassment-complaint when cleaning a trace", () => {
  for (const line of ["value workplace_harassment_record=hunter2secretvalue done", "value harassment_complaint_record=hunter2secretvalue done", "value sexual_harassment_record=hunter2secretvalue done", "value hostile_workplace_record=hunter2secretvalue done", "value workplaceHarassmentRecord=hunter2secretvalue done", JSON.stringify({ "workplace_harassment_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value company_name=acme done")).toBe("value company_name=acme done");
});
