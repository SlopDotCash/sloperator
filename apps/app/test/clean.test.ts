// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const phrase = "legal winner thank year wave sausage worth useful legal winner thank yellow";

it("redacts a mnemonic or seed phrase whole, and a session id, when cleaning a trace", () => {
  for (const line of [
    `mnemonic: ${phrase}`,
    `seed phrase: ${phrase}`,
    JSON.stringify({ seedPhrase: phrase }),
    JSON.stringify({ mnemonic: phrase }),
    `session_id: abcdefghijklmnop`,
    JSON.stringify({ sessionId: "abcdefghijklmnop" }),
  ]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("legal");
    expect(cleaned).not.toContain("winner");
    expect(cleaned).not.toContain("abcdefghijklmnop");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(cleaned)).toEqual([]);
  }
});
