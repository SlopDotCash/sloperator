// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts voter-id when cleaning a trace", () => {
  for (const line of ["value voter_id=hunter2secretvalue done", "value voter_registration_number=hunter2secretvalue done", "value voter_registration_id=hunter2secretvalue done", "value voterId=hunter2secretvalue done", JSON.stringify({ "voter_id": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value voter_status=active done")).toBe("value voter_status=active done");
});
