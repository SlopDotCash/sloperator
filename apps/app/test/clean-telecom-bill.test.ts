// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts telecom-bill when cleaning a trace", () => {
  for (const line of ["value phone_bill_amount=hunter2secretvalue done", "value mobile_data_usage_record=hunter2secretvalue done", "value telecom_bill_record=hunter2secretvalue done", "value internet_bill_amount=hunter2secretvalue done", "value phoneBillAmount=hunter2secretvalue done", JSON.stringify({ "phone_bill_amount": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value telecom_provider=acme done")).toBe("value telecom_provider=acme done");
});
