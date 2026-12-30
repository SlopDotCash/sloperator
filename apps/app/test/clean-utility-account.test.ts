// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts utility-account when cleaning a trace", () => {
  for (const line of ["value utility_account_number=hunter2secretvalue done", "value electricity_account_number=hunter2secretvalue done", "value water_account_number=hunter2secretvalue done", "value gas_account_number=hunter2secretvalue done", "value utilityAccountNumber=hunter2secretvalue done", JSON.stringify({ "utility_account_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value utility_provider=acme done")).toBe("value utility_provider=acme done");
});
