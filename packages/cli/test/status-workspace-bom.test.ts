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

it("status reads a pnpm-workspace.yaml that starts with a UTF-8 BOM", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-status-bom-"));
  try {
    fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "bom-check" }));
    for (const rel of ["libs/a", "apps/b"]) {
      fs.mkdirSync(path.join(root, rel), { recursive: true });
      fs.writeFileSync(path.join(root, rel, "package.json"), JSON.stringify({ name: rel }));
    }
    fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "\uFEFFpackages:\n  - libs/*\n");
    expect(await statusPackages(root)).toEqual(["libs/a"]);
    fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "\uFEFFpackages: [libs/*]\n");
    expect(await statusPackages(root)).toEqual(["libs/a"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
