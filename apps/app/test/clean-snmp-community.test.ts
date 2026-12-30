// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts snmp-community when cleaning a trace", () => {
  for (const line of ["value community_string=hunter2secretvalue done", "value snmp_community=hunter2secretvalue done", JSON.stringify({ "community_string": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value community_name=public done")).toBe("value community_name=public done");
});
