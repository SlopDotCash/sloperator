// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "pat-na1-" + "01234567-89ab-cdef-0123-456789abcdef";

it("redacts hubspot private app tokens when cleaning a trace", () => {
  const cleaned = clean(`key is ${token} ok`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).not.toEqual([]);
});
