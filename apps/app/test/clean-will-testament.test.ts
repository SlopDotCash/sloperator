// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts will-testament when cleaning a trace", () => {
  for (const line of ["value last_will_record=hunter2secretvalue done", "value testament_record=hunter2secretvalue done", "value living_will_record=hunter2secretvalue done", "value power_of_attorney_record=hunter2secretvalue done", "value lastWillRecord=hunter2secretvalue done", JSON.stringify({ "last_will_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value law_firm_name=acme done")).toBe("value law_firm_name=acme done");
});
