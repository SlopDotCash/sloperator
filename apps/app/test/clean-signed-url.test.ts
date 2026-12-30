// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts signed-url when cleaning a trace", () => {
  for (const line of ["value signed_url=hunter2secretvalue done", "value presigned_url=hunter2secretvalue done", "value pre_signed_url=hunter2secretvalue done", "value signed_uri=hunter2secretvalue done", JSON.stringify({ "signed_url": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value signed_count=3 done")).toBe("value signed_count=3 done");
});
