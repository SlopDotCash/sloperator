// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts mac-address when cleaning a trace", () => {
  for (const line of ["value mac_address=hunter2secretvalue done", "value device_mac_address=hunter2secretvalue done", "value wifi_mac=hunter2secretvalue done", "value ethernet_mac_address=hunter2secretvalue done", "value macAddress=hunter2secretvalue done", JSON.stringify({ "mac_address": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value mac_vendor=acme done")).toBe("value mac_vendor=acme done");
});
