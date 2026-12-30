// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts frequent-flyer-number when cleaning a trace", () => {
  for (const line of ["value frequent_flyer_number=hunter2secretvalue done", "value frequent_flyer_id=hunter2secretvalue done", "value loyalty_account_number=hunter2secretvalue done", "value loyalty_member_number=hunter2secretvalue done", "value frequentFlyerNumber=hunter2secretvalue done", JSON.stringify({ "frequent_flyer_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value loyalty_tier=gold done")).toBe("value loyalty_tier=gold done");
});
