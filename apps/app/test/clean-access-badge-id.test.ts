// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts access-badge-id when cleaning a trace", () => {
  for (const line of ["value badge_id=hunter2secretvalue done", "value badge_number=hunter2secretvalue done", "value access_card_number=hunter2secretvalue done", "value key_fob_id=hunter2secretvalue done", "value rfid_uid=hunter2secretvalue done", "value badgeId=hunter2secretvalue done", JSON.stringify({ "badge_id": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value badge_color=blue done")).toBe("value badge_color=blue done");
});
