// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts national-id when cleaning a trace", () => {
  for (const line of ["value national_id=hunter2secretvalue done", "value national_identity_number=hunter2secretvalue done", "value identity_card_number=hunter2secretvalue done", "value nationalId=hunter2secretvalue done", JSON.stringify({ "national_id": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value nationality=ID done")).toBe("value nationality=ID done");
});
