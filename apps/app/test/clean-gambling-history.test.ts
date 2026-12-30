// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts gambling-history when cleaning a trace", () => {
  for (const line of ["value gambling_history_record=hunter2secretvalue done", "value betting_account_balance=hunter2secretvalue done", "value casino_winnings_amount=hunter2secretvalue done", "value lottery_winnings_amount=hunter2secretvalue done", "value gamblingHistoryRecord=hunter2secretvalue done", JSON.stringify({ "gambling_history_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value casino_name=acme done")).toBe("value casino_name=acme done");
});
