// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts gift-card-voucher when cleaning a trace", () => {
  for (const line of ["value gift_card_number=hunter2secretvalue done", "value gift_card_code=hunter2secretvalue done", "value voucher_code=hunter2secretvalue done", "value redemption_code=hunter2secretvalue done", JSON.stringify({ "gift_card_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value gift_card_count=3 done")).toBe("value gift_card_count=3 done");
});
