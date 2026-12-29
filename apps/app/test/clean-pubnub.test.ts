// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const tokens = [
  "pub-c-" + "123e4567-e89b-42d3-a456-426614174000",
  "sec-c-" + "abc12345-def67890-ghi12345-jkl67890-mno12345-pqr6",
];

it("redacts PubNub keys when cleaning a trace", () => {
  for (const token of tokens) {
    const cleaned = clean(`value ${token} done`);
    expect(cleaned).not.toContain(token);
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
    expect(leaks(token)).toContain("pubnub");
  }
});
