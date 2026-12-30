// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts sexual-assault-examination when cleaning a trace", () => {
  for (const line of ["value sexual_assault_record=hunter2secretvalue done", "value rape_kit_record=hunter2secretvalue done", "value sexual_assault_examination_record=hunter2secretvalue done", "value assault_victim_record=hunter2secretvalue done", "value sexualAssaultRecord=hunter2secretvalue done", JSON.stringify({ "sexual_assault_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
