// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts personal-diary when cleaning a trace", () => {
  for (const line of ["value personal_diary_entry=hunter2secretvalue done", "value journal_entry_content=hunter2secretvalue done", "value private_journal_record=hunter2secretvalue done", "value diary_entry_content=hunter2secretvalue done", "value personalDiaryEntry=hunter2secretvalue done", JSON.stringify({ "personal_diary_entry": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value notebook_name=acme done")).toBe("value notebook_name=acme done");
});
