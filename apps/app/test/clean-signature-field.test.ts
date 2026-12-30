// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts signature-field when cleaning a trace", () => {
  for (const line of ["value signature=hunter2secretvalue done", "value x-signature=hunter2secretvalue done", "value sig=hunter2secretvalue done", JSON.stringify({ "signature": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value design=blue done")).toBe("value design=blue done");
});
