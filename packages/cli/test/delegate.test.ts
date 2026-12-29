import { expect, test } from "vitest";
import { runDelegatedTool } from "../src/commands/delegate.ts";
import type { CliContext } from "../src/runner.ts";

const ctx: CliContext = {
  rootDir: "/tmp",
  cwd: "/tmp",
  json: true,
  io: { writeOut: () => undefined, writeErr: () => undefined },
};

test("delegated JSON is still read when the tool logs after it", async () => {
  const result = await runDelegatedTool("qa", ["plan"], ["plan", "--json"], ctx, async (_argv, _rootDir, io) => {
    io.stdout("{\"ok\":true,\"stories\":3}\n");
    io.stdout("qa: wrote receipt\n");
    return 0;
  });
  expect(result).toMatchObject({ ok: true, data: { ok: true, stories: 3 } });
});

test("a delegated error is still read when the tool logs after it", async () => {
  const result = await runDelegatedTool("emulate", ["status"], ["status", "--json"], ctx, async (_argv, _rootDir, io) => {
    io.stdout("{\"error\":\"manifest is stale\"}\n");
    io.stdout("emulate: see docs\n");
    return 1;
  });
  expect(result).toMatchObject({ ok: false, message: "manifest is stale", exitCode: 1 });
});
