// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts visa-number when cleaning a trace", () => {
  for (const line of ["value visa_number=hunter2secretvalue done", "value visa_id=hunter2secretvalue done", "value residence_permit_number=hunter2secretvalue done", "value work_permit_number=hunter2secretvalue done", "value visaNumber=hunter2secretvalue done", JSON.stringify({ "visa_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value visa_type=tourist done")).toBe("value visa_type=tourist done");
});
