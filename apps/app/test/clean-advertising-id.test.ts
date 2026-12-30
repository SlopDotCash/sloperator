// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts advertising-id when cleaning a trace", () => {
  for (const line of ["value advertising_id=hunter2secretvalue done", "value idfa=hunter2secretvalue done", "value gaid=hunter2secretvalue done", "value advertising_identifier=hunter2secretvalue done", "value advertisingId=hunter2secretvalue done", JSON.stringify({ "advertising_id": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value ad_platform=meta done")).toBe("value ad_platform=meta done");
});
