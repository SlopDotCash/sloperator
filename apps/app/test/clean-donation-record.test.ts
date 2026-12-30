// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts donation-record when cleaning a trace", () => {
  for (const line of ["value donation_amount=hunter2secretvalue done", "value donor_record=hunter2secretvalue done", "value charitable_donation_amount=hunter2secretvalue done", "value tithe_amount=hunter2secretvalue done", "value donationAmount=hunter2secretvalue done", JSON.stringify({ "donation_amount": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value charity_name=acme done")).toBe("value charity_name=acme done");
});
