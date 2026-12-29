import { expect, it } from "vitest";
import { pullOf } from "../src/ui/words.ts";

const entry = (result: string) => ({ kind: "Review", result }) as unknown as Parameters<typeof pullOf>[0];

it("reads the pull number past a trailing slash, query or fragment", () => {
  expect(pullOf(entry("https://github.com/o/r/pull/123"))).toBe(123);
  expect(pullOf(entry("https://github.com/o/r/pull/123/"))).toBe(123);
  expect(pullOf(entry("https://github.com/o/r/pull/123?notification_referrer_id=x"))).toBe(123);
  expect(pullOf(entry("https://github.com/o/r/pull/123#issuecomment-1"))).toBe(123);
  expect(pullOf(entry("https://github.com/o/r/pull/123abc"))).toBe(0);
});
