// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts tattoo-removal when cleaning a trace", () => {
  for (const line of ["value tattoo_removal_record=hunter2secretvalue done", "value laser_tattoo_removal_record=hunter2secretvalue done", "value tattoo_history_record=hunter2secretvalue done", "value body_art_removal_record=hunter2secretvalue done", "value tattooRemovalRecord=hunter2secretvalue done", JSON.stringify({ "tattoo_removal_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
