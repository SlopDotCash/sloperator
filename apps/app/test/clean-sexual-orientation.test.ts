// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts sexual-orientation when cleaning a trace", () => {
  for (const line of ["value sexual_orientation_record=hunter2secretvalue done", "value gender_identity_record=hunter2secretvalue done", "value lgbtq_identity_record=hunter2secretvalue done", "value coming_out_record=hunter2secretvalue done", "value sexualOrientationRecord=hunter2secretvalue done", JSON.stringify({ "sexual_orientation_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value organization_name=acme done")).toBe("value organization_name=acme done");
});
