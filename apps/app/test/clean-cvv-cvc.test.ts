// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts cvv-cvc when cleaning a trace", () => {
  for (const line of ["value cvv=hunter2secretvalue done", "value cvc=hunter2secretvalue done", "value card_cvv=hunter2secretvalue done", JSON.stringify({ "cvv": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value cvv_count=3 done")).toBe("value cvv_count=3 done");
});
