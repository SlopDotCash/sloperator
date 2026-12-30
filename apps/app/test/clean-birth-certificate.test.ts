// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts birth-certificate when cleaning a trace", () => {
  for (const line of ["value birth_certificate_number=hunter2secretvalue done", "value marriage_certificate_number=hunter2secretvalue done", "value death_certificate_number=hunter2secretvalue done", "value birthCertificateNumber=hunter2secretvalue done", JSON.stringify({ "birth_certificate_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value certificate_type=birth done")).toBe("value certificate_type=birth done");
});
