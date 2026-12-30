// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts medical-bill when cleaning a trace", () => {
  for (const line of ["value medical_bill_amount=hunter2secretvalue done", "value hospital_bill_record=hunter2secretvalue done", "value ambulance_bill_amount=hunter2secretvalue done", "value medical_invoice_record=hunter2secretvalue done", "value medicalBillAmount=hunter2secretvalue done", JSON.stringify({ "medical_bill_amount": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value hospital_name=acme done")).toBe("value hospital_name=acme done");
});
