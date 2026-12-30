// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts booking-reference when cleaning a trace", () => {
  for (const line of ["value booking_reference=hunter2secretvalue done", "value reservation_code=hunter2secretvalue done", "value record_locator=hunter2secretvalue done", "value confirmation_number=hunter2secretvalue done", "value pnr=hunter2secretvalue done", JSON.stringify({ "booking_reference": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value booking_count=3 done")).toBe("value booking_count=3 done");
});
