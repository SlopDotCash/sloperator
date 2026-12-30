// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts union-membership when cleaning a trace", () => {
  for (const line of ["value union_membership=hunter2secretvalue done", "value union_member_id=hunter2secretvalue done", "value trade_union_membership=hunter2secretvalue done", "value union_dues_amount=hunter2secretvalue done", "value unionMembership=hunter2secretvalue done", JSON.stringify({ "union_membership": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value union_name=acme done")).toBe("value union_name=acme done");
});
