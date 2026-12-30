// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts tax-id when cleaning a trace", () => {
  for (const line of ["value tax_id=hunter2secretvalue done", "value tax_identifier=hunter2secretvalue done", "value taxpayer_id=hunter2secretvalue done", "value ein=hunter2secretvalue done", "value employer_identification_number=hunter2secretvalue done", JSON.stringify({ "tax_id": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value tax_year=2026 done")).toBe("value tax_year=2026 done");
});
