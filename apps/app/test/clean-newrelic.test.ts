// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

const token = "NRAK-" + "A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q7R8";

it("redacts a New Relic user key when cleaning a trace", () => {
  const cleaned = clean(`value ${token} done`);
  expect(cleaned).not.toContain(token);
  expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(token)).toContain("new-relic");
});
