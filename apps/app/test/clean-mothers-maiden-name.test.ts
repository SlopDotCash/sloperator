// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts mothers-maiden-name when cleaning a trace", () => {
  for (const line of ["value mother_maiden_name=hunter2secretvalue done", "value mothers_maiden_name=hunter2secretvalue done", "value maiden_name=hunter2secretvalue done", "value motherMaidenName=hunter2secretvalue done", JSON.stringify({ "mother_maiden_name": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value mother_first_name=ada done")).toBe("value mother_first_name=ada done");
});
