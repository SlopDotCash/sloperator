import { expect, test } from "vitest";
import { clean, leaks } from "../src/clean.ts";

test("clean redacts secrets passed as a space-separated flag value", () => {
  for (const line of [
    "run --password hunter2 now",
    "run --api-key abc123 now",
    'run --token "s3cr3t" now',
    JSON.stringify({ cmd: "run --password hunter2 now" }),
  ]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2");
    expect(cleaned).not.toContain("abc123");
    expect(cleaned).not.toContain("s3cr3t");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(leaks("run --password hunter2 now")).toContain("secret");
});

test("clean leaves flag placeholders and following flags alone", () => {
  expect(clean("run --password <value> now")).toBe("run --password <value> now");
  expect(clean("run --password --help")).toBe("run --password --help");
});
