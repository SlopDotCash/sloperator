// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts military-id when cleaning a trace", () => {
  for (const line of ["value military_service_number=hunter2secretvalue done", "value veteran_id_number=hunter2secretvalue done", "value service_member_id=hunter2secretvalue done", "value discharge_status=hunter2secretvalue done", "value militaryServiceNumber=hunter2secretvalue done", JSON.stringify({ "military_service_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value military_branch=army done")).toBe("value military_branch=army done");
});
