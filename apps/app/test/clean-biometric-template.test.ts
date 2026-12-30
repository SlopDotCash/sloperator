// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts biometric-template when cleaning a trace", () => {
  for (const line of ["value biometric_template=hunter2secretvalue done", "value fingerprint_template=hunter2secretvalue done", "value voiceprint=hunter2secretvalue done", "value face_embedding=hunter2secretvalue done", JSON.stringify({ "biometric_template": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value biometric_enabled=true done")).toBe("value biometric_enabled=true done");
});
