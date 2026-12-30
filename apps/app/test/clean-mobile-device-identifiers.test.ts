// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts mobile-device-identifiers when cleaning a trace", () => {
  for (const line of ["value imei=hunter2secretvalue done", "value device_imei=hunter2secretvalue done", "value iccid=hunter2secretvalue done", "value imsi=hunter2secretvalue done", "value imei=hunter2secretvalue done", JSON.stringify({ "imei": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value device_model=pixel done")).toBe("value device_model=pixel done");
});
