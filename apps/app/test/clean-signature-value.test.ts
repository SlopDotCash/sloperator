// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts signature-value when cleaning a trace", () => {
  for (const line of ["value signature_value=hunter2secretvalue done", "value signature_hex=hunter2secretvalue done", "value sig_value=hunter2secretvalue done", JSON.stringify({ "signature_value": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value signature_count=3 done")).toBe("value signature_count=3 done");
});
