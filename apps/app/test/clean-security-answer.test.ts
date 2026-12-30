// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts security-answer when cleaning a trace", () => {
  for (const line of ["value security_answer=hunter2secretvalue done", "value securityAnswers=hunter2secretvalue done", "value user_security_answer=hunter2secretvalue done", JSON.stringify({ "security_answer": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value security_question=pet done")).toBe("value security_question=pet done");
});
