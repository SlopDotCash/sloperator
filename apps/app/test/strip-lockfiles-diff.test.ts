import { expect, it } from "vitest";
import { stripLockfilesFromDiff } from "../src/repo.vibe";

const diff = [
  'diff --git "a/caf\\303\\251/yarn.lock" "b/caf\\303\\251/yarn.lock"',
  "+lock noise",
  "diff --git a/package-lock.json b/package-lock.json",
  "+more lock noise",
  "diff --git a/docs/package-lock.json.md b/docs/package-lock.json.md",
  "+docs",
  "diff --git a/src/x.ts b/src/x.ts",
  "+code",
  "",
].join("\n");

it("strips a lockfile whose diff path git quoted", () => {
  const kept = stripLockfilesFromDiff(diff);
  expect(kept).not.toContain("lock noise");
  expect(kept).not.toContain("more lock noise");
  expect(kept).toContain("+docs");
  expect(kept).toContain("+code");
});
