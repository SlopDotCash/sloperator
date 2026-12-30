// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts bankruptcy-eviction when cleaning a trace", () => {
  for (const line of ["value bankruptcy_record=hunter2secretvalue done", "value bankruptcy_case_number=hunter2secretvalue done", "value eviction_record=hunter2secretvalue done", "value eviction_history=hunter2secretvalue done", "value bankruptcyRecord=hunter2secretvalue done", JSON.stringify({ "bankruptcy_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
