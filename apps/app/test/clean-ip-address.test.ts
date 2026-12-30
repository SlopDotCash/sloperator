// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts ip-address when cleaning a trace", () => {
  for (const line of ["value ip_address=hunter2secretvalue done", "value user_ip_address=hunter2secretvalue done", "value client_ip=hunter2secretvalue done", "value ipv4_address=hunter2secretvalue done", "value ipAddress=hunter2secretvalue done", JSON.stringify({ "ip_address": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value ip_version=4 done")).toBe("value ip_version=4 done");
});
