import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { commands, runCli } from "../src/index.ts";

async function statusPackages(rootDir: string): Promise<readonly string[]> {
  const out: string[] = [];
  const code = await runCli({
    argv: ["status", "--json"],
    commands,
    rootDir,
    cwd: rootDir,
    io: { writeOut: (text) => { out.push(text); }, writeErr: () => undefined },
  });
  expect(code).toBe(0);
  const parsed = JSON.parse(out.join("")) as { readonly data: { readonly packages: readonly { readonly name: string }[] } };
  return parsed.data.packages.map((pkg) => pkg.name);
}

it("status reports no packages when pnpm-workspace.yaml declares an empty packages list", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-status-empty-"));
  try {
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "root-only" }));
    for (const rel of ["apps/app", "packages/lib"]) {
      fs.mkdirSync(path.join(root, rel), { recursive: true });
      fs.writeFileSync(path.join(root, rel, "package.json"), JSON.stringify({ name: rel }));
    }
    fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages: []\n");
    expect(await statusPackages(root)).toEqual([]);
    fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "catalog:\n  react: 19.0.0\n");
    expect(await statusPackages(root)).toEqual(["apps/app", "packages/lib"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
