// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts home-address when cleaning a trace", () => {
  for (const line of ["value home_address=hunter2secretvalue done", "value street_address=hunter2secretvalue done", "value residential_address=hunter2secretvalue done", "value mailing_address=hunter2secretvalue done", "value homeAddress=hunter2secretvalue done", JSON.stringify({ "home_address": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value address_country=ID done")).toBe("value address_country=ID done");
});
