import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, it, vi } from "vitest";
import { installPlan } from "../src/host.node.ts";

vi.mock("@repo/app", () => ({
  Engine: { clis: [] },
  Host: {},
  HostFailed: class HostFailed extends Error {
    readonly what: string;
    readonly why: string;
    readonly reason: string;
    constructor(fields: { what: string; why: string; reason: string }) {
      super(fields.why);
      this.what = fields.what;
      this.why = fields.why;
      this.reason = fields.reason;
    }
  },
}));

it("install plans name the missing downloader instead of offering a curl pipe without curl, and use the Linux brew formula for codex", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sloperator-install-plan-"));
  try {
    const tool = (name: string): string => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, name), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      return dir;
    };
    for (const program of ["claude", "grok", "agy", "boat"]) {
      const plan = installPlan("Linux", program, "");
      expect("why" in plan ? plan.why : "").toContain("curl");
    }
    const withCurl = installPlan("Linux", "claude", tool("curl"));
    expect("args" in withCurl ? withCurl.args.join(" ") : "").toContain("claude.ai");
    const brewDir = tool("brew");
    expect(installPlan("Linux", "codex", brewDir)).toEqual({
      file: path.join(brewDir, "brew"),
      args: ["install", "codex"],
    });
    expect(installPlan("MacOS", "codex", brewDir)).toEqual({
      file: path.join(brewDir, "brew"),
      args: ["install", "--cask", "codex"],
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
