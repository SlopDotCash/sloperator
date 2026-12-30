// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts safe-deposit-box when cleaning a trace", () => {
  for (const line of ["value safe_deposit_box_record=hunter2secretvalue done", "value safe_deposit_inventory_record=hunter2secretvalue done", "value vault_access_record=hunter2secretvalue done", "value lockbox_access_record=hunter2secretvalue done", "value safeDepositBoxRecord=hunter2secretvalue done", JSON.stringify({ "safe_deposit_box_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value bank_name=acme done")).toBe("value bank_name=acme done");
});
