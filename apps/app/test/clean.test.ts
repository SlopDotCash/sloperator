import { expect, test } from "vitest";
import { clean, leaks } from "../src/clean.ts";

test("clean redacts Digest authorization parameters", () => {
  const line = 'Authorization: Digest username="ada", realm="api", nonce="abc123", uri="/x", response="0123456789abcdef0123456789abcdef"';
  const cleaned = clean(line);
  expect(cleaned).not.toContain("ada");
  expect(cleaned).not.toContain("0123456789abcdef");
  expect(leaks(cleaned)).toEqual([]);
  expect(leaks(line)).toContain("authorization");
});

test("clean redacts Digest parameters inside a JSON line", () => {
  const line = JSON.stringify({ header: 'Proxy-Authorization: Digest username="ada", response="0123456789abcdef0123456789abcdef"' });
  const cleaned = clean(line);
  expect(cleaned).not.toContain("ada");
  expect(cleaned).not.toContain("0123456789abcdef");
  expect(leaks(cleaned)).toEqual([]);
});
