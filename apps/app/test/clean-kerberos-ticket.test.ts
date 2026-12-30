// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts kerberos-ticket when cleaning a trace", () => {
  for (const line of ["value kerberos_ticket=hunter2secretvalue done", "value keytab=hunter2secretvalue done", JSON.stringify({ "kerberos_ticket": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value kerberos_realm=example done")).toBe("value kerberos_realm=example done");
});
