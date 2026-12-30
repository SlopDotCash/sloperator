// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts email-archive when cleaning a trace", () => {
  for (const line of ["value email_archive_record=hunter2secretvalue done", "value inbox_message_record=hunter2secretvalue done", "value sent_email_record=hunter2secretvalue done", "value email_thread_content=hunter2secretvalue done", "value emailArchiveRecord=hunter2secretvalue done", JSON.stringify({ "email_archive_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value mailbox_provider=acme done")).toBe("value mailbox_provider=acme done");
});
