// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts credential-files when cleaning a trace", () => {
  for (const line of ["value kubeconfig=hunter2secretvalue done", "value netrc=hunter2secretvalue done", "value npmrc=hunter2secretvalue done", "value dockercfg=hunter2secretvalue done", JSON.stringify({ "kubeconfig": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value npm_registry=public done")).toBe("value npm_registry=public done");
});
