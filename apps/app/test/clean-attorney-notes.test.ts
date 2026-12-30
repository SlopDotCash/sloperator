// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts attorney-notes when cleaning a trace", () => {
  for (const line of ["value attorney_client_notes=hunter2secretvalue done", "value legal_advice_notes=hunter2secretvalue done", "value litigation_record=hunter2secretvalue done", "value settlement_amount=hunter2secretvalue done", "value attorneyClientNotes=hunter2secretvalue done", JSON.stringify({ "attorney_client_notes": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value law_firm_name=acme done")).toBe("value law_firm_name=acme done");
});
