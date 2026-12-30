// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts criminal-expungement when cleaning a trace", () => {
  for (const line of ["value expungement_record=hunter2secretvalue done", "value record_sealing_record=hunter2secretvalue done", "value sealed_court_record=hunter2secretvalue done", "value expunged_conviction_record=hunter2secretvalue done", "value expungementRecord=hunter2secretvalue done", JSON.stringify({ "expungement_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
