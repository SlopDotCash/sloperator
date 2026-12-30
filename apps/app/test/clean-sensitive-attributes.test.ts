// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts sensitive-attributes when cleaning a trace", () => {
  for (const line of ["value religious_belief=hunter2secretvalue done", "value political_affiliation=hunter2secretvalue done", "value sexual_orientation=hunter2secretvalue done", "value ethnic_origin=hunter2secretvalue done", "value religiousBelief=hunter2secretvalue done", JSON.stringify({ "religious_belief": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value preferred_language=en done")).toBe("value preferred_language=en done");
});
