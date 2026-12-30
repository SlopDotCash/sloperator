// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts device-serial when cleaning a trace", () => {
  for (const line of ["value device_serial_number=hunter2secretvalue done", "value hardware_serial_number=hunter2secretvalue done", "value product_serial_number=hunter2secretvalue done", "value serial_number=hunter2secretvalue done", "value deviceSerialNumber=hunter2secretvalue done", JSON.stringify({ "device_serial_number": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value device_model=acme done")).toBe("value device_model=acme done");
});
