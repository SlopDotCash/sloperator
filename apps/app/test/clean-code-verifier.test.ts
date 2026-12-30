// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts code-verifier when cleaning a trace", () => {
  for (const line of ["value code_verifier=hunter2secretvalue done", "value codeVerifier=hunter2secretvalue done", JSON.stringify({ "code_verifier": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value code_verifier_count=3 done")).toBe("value code_verifier_count=3 done");
});
