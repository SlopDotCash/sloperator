// spec/tui/index.md, "Story: Keep my sign-ins safe on any machine"
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { keyringOf } from "../gen/tui.ts";
import { chooseVault } from "../src/keeper.ts";
import { systemOf } from "../src/places.ts";

const system = systemOf(process.platform) ?? "Linux";
const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"));

it("starts on the keyring when secrets.json is malformed, leaving the file as it is", async () => {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), "sloperator-keeper-")));
  const tools = realpathSync(mkdtempSync(path.join(tmpdir(), "sloperator-tools-")));
  try {
    const badFile = path.join(folder, "secrets.json");
    writeFileSync(badFile, "[1]", { mode: 0o600 });
    writeFileSync(path.join(folder, "keeper"), `${keyringOf(system)}\n`);
    const stranded = await Effect.runPromise(chooseVault(system, folder, () => "", env));
    expect(stranded.vault.kind).toBe(keyringOf(system));
    expect(JSON.stringify(await Effect.runPromiseExit(stranded.vault.recall("github/bob")))).toContain("Missing");
    expect(readFileSync(badFile, "utf8")).toBe("[1]");
    if (system === "Linux") {
      const answering = path.join(tools, "secret-tool");
      writeFileSync(answering, "#!/bin/sh\ncase \"$1\" in\n  store) cat > \"$0.value\" ;;\n  lookup) cat \"$0.value\" 2>/dev/null || true ;;\n  clear) rm -f \"$0.value\" ;;\nesac\n", { mode: 0o700 });
      const rescued = await Effect.runPromise(chooseVault(system, folder, () => answering, env));
      expect(rescued.vault.kind).toBe("SecretService");
      expect(rescued.warning).toContain("secrets.json");
      await Effect.runPromise(rescued.vault.keep("github/bob", "gho_BOB"));
      expect(await Effect.runPromise(rescued.vault.recall("github/bob"))).toBe("gho_BOB");
      expect(readFileSync(badFile, "utf8")).toBe("[1]");
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
    rmSync(tools, { recursive: true, force: true });
  }
});
