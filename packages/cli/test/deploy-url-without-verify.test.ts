import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { commands, runCli } from "../src/index.ts";

it("deploy rejects --url when neither --verify nor --verify-only is given", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-deploy-url-"));
  try {
    for (const argv of [
      ["deploy", "--url", "https://example.com", "--json"],
      ["deploy", "--dry-run", "--url", "https://example.com", "--json"],
      ["deploy", "--destroy", "--url", "https://example.com", "--json"],
    ]) {
      const out: string[] = [];
      const code = await runCli({
        argv,
        commands,
        rootDir: root,
        cwd: root,
        io: { writeOut: (text) => { out.push(text); }, writeErr: () => undefined },
      });
      expect(code).toBe(2);
      expect(JSON.parse(out.join(""))).toMatchObject({
        ok: false,
        command: "deploy",
        error: expect.stringContaining("--url") as string,
      });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
