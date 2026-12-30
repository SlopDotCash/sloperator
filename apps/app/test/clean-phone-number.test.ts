// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts phone-number when cleaning a trace", () => {
  for (const line of ["value phone_number=hunter2secretvalue done", "value mobile_number=hunter2secretvalue done", "value telephone_number=hunter2secretvalue done", "value cell_phone=hunter2secretvalue done", "value phoneNumber=hunter2secretvalue done", JSON.stringify({ "phone_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value phone_country_code=62 done")).toBe("value phone_country_code=62 done");
});
