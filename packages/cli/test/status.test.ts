import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { commands, runCli } from "../src/index.ts";

test("status reads a flow-style packages list spanning several lines", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-status-flow-"));
  try {
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "flow-check" }));
    fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), [
      "packages: [",
      "  'libs/*',",
      "  \"tools/*\",",
      "]",
      "",
    ].join("\n"));
    for (const [dir, name] of [["libs/foo", "foo"], ["tools/bar", "bar"], ["apps/baz", "baz"]] as const) {
      fs.mkdirSync(path.join(root, dir), { recursive: true });
      fs.writeFileSync(path.join(root, dir, "package.json"), JSON.stringify({ name }));
    }
    const out: string[] = [];
    const code = await runCli({
      argv: ["status", "--json"],
      commands,
      rootDir: root,
      cwd: root,
      io: { writeOut: (text) => { out.push(text); }, writeErr: () => undefined },
    });
    expect(code).toBe(0);
    const parsed = JSON.parse(out.join("")) as { data: { packages: readonly { name: string }[] } };
    expect(parsed.data.packages.map((pkg) => pkg.name)).toEqual(["foo", "bar"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
