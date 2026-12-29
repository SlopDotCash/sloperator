// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts Cookie and Set-Cookie header values before a trace leaves", () => {
  const cleaned = clean("Cookie: session=abc123secretvalue; theme=dark\nSet-Cookie: sid=abc123secretvalue; HttpOnly; Secure");
  expect(cleaned).not.toContain("abc123secretvalue");
  expect(cleaned).toContain("Cookie: [REDACTED:CREDENTIAL]");
  expect(cleaned).toContain("Set-Cookie: [REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks("Cookie: session=abc123secretvalue")).toContain("cookie");
});
