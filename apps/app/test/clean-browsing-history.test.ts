// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts browsing-history when cleaning a trace", () => {
  for (const line of ["value browsing_history=hunter2secretvalue done", "value search_history=hunter2secretvalue done", "value location_history=hunter2secretvalue done", "value watch_history=hunter2secretvalue done", "value browsingHistory=hunter2secretvalue done", JSON.stringify({ "browsing_history": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value history_count=3 done")).toBe("value history_count=3 done");
});
