import { execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { text as readText } from "node:stream/consumers";
import { chromium } from "playwright";
import { buildTokenProject } from "vibestack/design/project";
import { describe, expect, test } from "vitest";
import { extractDeployedUrl } from "../src/commands/deploy.ts";
import { commands, defineCommand, runCli, type CliIo } from "../src/index.ts";

const templateRoot = path.resolve(import.meta.dirname, "../../..");
const mainPath = path.resolve(import.meta.dirname, "../src/main.ts");

function createRecorder(): { readonly io: CliIo; readonly out: () => string; readonly err: () => string } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    io: {
      writeOut: (text) => {
        stdout.push(text);
      },
      writeErr: (text) => {
        stderr.push(text);
      },
    },
    out: () => stdout.join(""),
    err: () => stderr.join(""),
  };
}

function parseJson(raw: string): unknown {
  return JSON.parse(raw) as unknown;
}

async function freePort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve) => { server.listen(0, resolve); });
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  return port;
}

async function hmrSocket(url: string): Promise<WebSocket> {
  const client = await (await fetch(new URL("@vite/client", url))).text();
  const token = /const wsToken = "([^"]+)"/.exec(client)?.[1] ?? "";
  return new WebSocket(`${url.replace(/^http/, "ws")}?token=${token}`, "vite-hmr");
}

interface HmrMessage {
  readonly type: string;
  readonly event?: string;
  readonly data?: { readonly css?: string };
  readonly updates?: readonly { readonly path: string; readonly acceptedPath?: string }[];
}

function nextHmrMessage(socket: WebSocket, matches: (message: HmrMessage) => boolean): Promise<HmrMessage> {
  return new Promise((resolve) => {
    const listen = (event: MessageEvent<string>) => {
      const message = parseJson(event.data) as HmrMessage;
      if (!matches(message)) return;
      socket.removeEventListener("message", listen);
      resolve(message);
    };
    socket.addEventListener("message", listen);
  });
}

function scratchApp(): { readonly root: string; readonly app: string; readonly tokens: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tokens-hmr-"));
  const app = path.join(root, "apps/app");
  const design = path.join(root, "packages/design-system");
  const modules = path.join(templateRoot, "apps/app/node_modules");
  for (const file of ["tsconfig.base.json", "apps/app/package.json", "apps/app/tsconfig.json", "apps/app/vite.config.ts", "apps/app/index.html", "apps/app/src", "apps/app/gen", "packages/design-system/package.json", "packages/design-system/tokens.json", "packages/design-system/design.md"]) {
    fs.cpSync(path.join(templateRoot, file), path.join(root, file), { recursive: true });
  }
  fs.symlinkSync(fs.realpathSync(path.join(templateRoot, "packages/design-system/node_modules")), path.join(design, "node_modules"));
  const installed = fs.readdirSync(modules).filter((name) => !name.startsWith("."))
    .flatMap((name) => name.startsWith("@") ? fs.readdirSync(path.join(modules, name)).map((scoped) => `${name}/${scoped}`) : [name]);
  for (const name of installed) {
    const link = path.join(app, "node_modules", name);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(name === "@repo/design-system" ? design : fs.realpathSync(path.join(modules, name)), link);
  }
  buildTokenProject(design);
  return { root, app, tokens: path.join(design, "tokens.json") };
}

describe("project CLI", () => {
  test("lists registered commands in human and JSON help output", async () => {
    const human = createRecorder();
    expect(await runCli({ argv: ["--help"], commands, rootDir: templateRoot, cwd: templateRoot, io: human.io })).toBe(0);
    expect(human.out()).toContain("Usage: pnpm cli <command> [options]");
    expect(human.out()).toContain("status");

    const structured = createRecorder();
    expect(await runCli({ argv: ["help", "--json"], commands, rootDir: templateRoot, cwd: templateRoot, io: structured.io })).toBe(0);
    expect(parseJson(structured.out())).toEqual({
      ok: true,
      command: "help",
      data: {
        commands: [
          {
            name: "status",
            summary: "Inspect workspace packages, specs, and generated outputs",
            usage: "pnpm cli status [--package <name|path>] [--json]",
            flags: {
              package: {
                kind: "string",
                short: "p",
                description: "Filter to one workspace package by name or relative path",
              },
            },
          },
          {
            name: "deploy",
            summary: "Plan, deploy, verify, or destroy Cloudflare infrastructure via Alchemy",
            usage: "pnpm cli deploy [--stage <name>] [--dry-run] [--verify] [--verify-only] [--destroy] [--url <url>] [--json]",
            flags: {
              stage: {
                kind: "string",
                short: "s",
                description: "Target stage (defaults to worktree-scoped dev_<user>_<worktree>)",
              },
              "dry-run": {
                kind: "boolean",
                description: "Run `alchemy plan` without mutating cloud resources",
              },
              verify: {
                kind: "boolean",
                description: "Verify live HTTP endpoints after deploy",
              },
              "verify-only": {
                kind: "boolean",
                description: "Verify --url directly without deploying",
              },
              destroy: {
                kind: "boolean",
                description: "Destroy resources for the target stage",
              },
              url: {
                kind: "string",
                description: "Explicit base URL to verify when running --verify or --verify-only",
              },
            },
          },
          {
            name: "emulate",
            summary: "Audit external services, check emulator verification status, capture real API shapes, or verify parity",
            usage: "pnpm cli emulate <audit|status|capture|verify> [options] [--json]",
            flags: {
              manifest: { kind: "string", description: "Path to emulator manifest (defaults to emulators/manifest.json)" },
              "strict-verified": { kind: "boolean", description: "Fail status if any emulator is unverified or stale" },
              service: { kind: "string", description: "Service name for capture or verify" },
              url: { kind: "string", description: "Live API URL for capture" },
              method: { kind: "string", description: "HTTP method for capture or verify" },
              header: { kind: "string", multiple: true, description: "HTTP header in Key: Value format for capture or verify" },
              body: { kind: "string", description: "JSON or text request body for capture or verify" },
              out: { kind: "string", description: "Output file path for redacted capture" },
              capture: { kind: "string", description: "Path to redacted real-API capture file for verify" },
              "emulator-url": { kind: "string", description: "Local emulator URL for verify" },
              path: { kind: "string", description: "Request path override on the emulator for verify" },
              "allow-extra-keys": { kind: "boolean", description: "Allow extra keys in emulator responses during verify" },
              "ignore-key": { kind: "string", multiple: true, description: "Response key to ignore during shape diffing" },
              timeout: { kind: "string", description: "Request timeout in milliseconds for capture or verify" },
            },
          },
          {
            name: "qa",
            summary: "Plan, run, record, or inspect cached story-driven QA over spec/**/*.md stories",
            usage: "pnpm cli qa <plan|run|record|status|clean> [options] [--json]",
            flags: {
              changed: { kind: "boolean", description: "Scope QA to stories affected by uncommitted or branch changes" },
              base: { kind: "string", description: "Base git ref for computing changed files" },
              story: { kind: "string", description: "Filter or select a story by id, slug, or title query" },
              all: { kind: "boolean", description: "Select every story regardless of changed files" },
              "no-cache": { kind: "boolean", description: "Run selected story tests without reusing cached QA receipts" },
              summary: { kind: "boolean", description: "Omit the full per-story list from qa plan, run, or status output" },
              status: { kind: "string", description: "Receipt status (pass or fail) for qa record" },
              evidence: { kind: "string", description: "Evidence bundle path for qa record" },
              note: { kind: "string", description: "Short note for qa record" },
              branch: { kind: "string", description: "Branch name override for QA receipts" },
            },
          },
        ],
      },
    });

    const single = createRecorder();
    expect(await runCli({ argv: ["status", "--help", "--json"], commands, rootDir: templateRoot, cwd: templateRoot, io: single.io })).toBe(0);
    expect(parseJson(single.out())).toEqual({
      ok: true,
      command: "help",
      data: {
        name: "status",
        summary: "Inspect workspace packages, specs, and generated outputs",
        usage: "pnpm cli status [--package <name|path>] [--json]",
        flags: {
          package: {
            kind: "string",
            short: "p",
            description: "Filter to one workspace package by name or relative path",
          },
        },
      },
    });
  });

  test("status inspects workspace packages and specs and supports filtering", async () => {
    const all = createRecorder();
    expect(await runCli({ argv: ["status", "--json"], commands, rootDir: templateRoot, cwd: templateRoot, io: all.io })).toBe(0);
    const parsed = parseJson(all.out()) as {
      readonly ok: boolean;
      readonly command: string;
      readonly data: {
        readonly project: string;
        readonly specs: readonly string[];
        readonly packages: readonly { readonly name: string; readonly path: string }[];
      };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.command).toBe("status");
    expect(parsed.data.specs).toContain("spec/index.md");
    expect(parsed.data.specs.some((spec) => spec.startsWith("spec/product/"))).toBe(false);
    expect(parsed.data.packages.map((pkg) => pkg.name)).toEqual(["@repo/app", "@repo/tui", "@repo/cli", "@repo/design-system", "@repo/ui"]);

    const excludedTmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-status-exclude-"));
    try {
      fs.writeFileSync(path.join(excludedTmp, "package.json"), JSON.stringify({ name: "exclude-check" }));
      fs.writeFileSync(path.join(excludedTmp, "vibestack.json"), JSON.stringify({ spec: { exclude: ["product", "notes/draft.md"] } }));
      for (const rel of ["spec/index.md", "spec/app/index.md", "spec/product/prd.md", "spec/product/research.md", "spec/notes/draft.md", "spec/notes/keep.md"]) {
        fs.mkdirSync(path.dirname(path.join(excludedTmp, rel)), { recursive: true });
        fs.writeFileSync(path.join(excludedTmp, rel), "# Doc\n");
      }
      const excluded = createRecorder();
      expect(await runCli({ argv: ["status", "--json"], commands, rootDir: excludedTmp, cwd: excludedTmp, io: excluded.io })).toBe(0);
      expect((parseJson(excluded.out()) as { readonly data: { readonly specs: readonly string[] } }).data.specs).toEqual([
        "spec/app/index.md",
        "spec/index.md",
        "spec/notes/keep.md",
      ]);
    } finally {
      fs.rmSync(excludedTmp, { recursive: true, force: true });
    }

    for (const [label, yaml, expected] of [
      ["indentless", 'packages:\n- "libs/*"\n- "!libs/skip"\ncatalog:\n- "apps/*"\n', ["libs/foo"]],
      ["flow-multi", 'packages: [\n  "libs/*",\n  "!libs/skip",\n]\n', ["libs/foo"]],
      ["empty-flow", "packages: []\n", []],
      ["empty-block", "packages:\ncatalog:\n  react: 19\n", []],
    ] as const) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `cli-status-${label}-`));
      try {
        fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: `${label}-check` }));
        fs.writeFileSync(path.join(tmp, "pnpm-workspace.yaml"), yaml);
        for (const [rel, name] of [["libs/foo", "foo"], ["libs/skip", "skip"], ["apps/bar", "bar"], ["packages/baz", "baz"]]) {
          fs.mkdirSync(path.join(tmp, rel), { recursive: true });
          fs.writeFileSync(path.join(tmp, rel, "package.json"), JSON.stringify({ name }));
        }
        const recorder = createRecorder();
        expect(await runCli({ argv: ["status", "--json"], commands, rootDir: tmp, cwd: tmp, io: recorder.io })).toBe(0);
        expect((parseJson(recorder.out()) as {
          readonly data: { readonly packages: readonly { readonly path: string }[] };
        }).data.packages.map((pkg) => pkg.path)).toEqual(expected);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }

    const filtered = createRecorder();
    expect(await runCli({ argv: ["status", "-p", "@repo/app", "--json"], commands, rootDir: templateRoot, cwd: templateRoot, io: filtered.io })).toBe(0);
    const filteredParsed = parseJson(filtered.out()) as {
      readonly ok: boolean;
      readonly command: string;
      readonly data: {
        readonly packages: readonly { readonly name: string; readonly path: string }[];
      };
    };
    expect(filteredParsed.ok).toBe(true);
    expect(filteredParsed.command).toBe("status");
    expect(filteredParsed.data.packages.map((pkg) => ({ name: pkg.name, path: pkg.path }))).toEqual([
      { name: "@repo/app", path: "apps/app" },
    ]);

    const missing = createRecorder();
    expect(await runCli({ argv: ["status", "--package", "@repo/missing", "--json"], commands, rootDir: templateRoot, cwd: templateRoot, io: missing.io })).toBe(2);
    const missingParsed = parseJson(missing.out()) as { readonly ok: boolean; readonly command: string; readonly error: string };
    expect(missingParsed.ok).toBe(false);
    expect(missingParsed.command).toBe("status");
    expect(missingParsed.error).toContain("@repo/missing");
  });

  test("returns exit code 2 on unknown commands and unknown flags", async () => {
    const unknownCmd = createRecorder();
    expect(await runCli({ argv: ["nope"], commands, rootDir: templateRoot, cwd: templateRoot, io: unknownCmd.io })).toBe(2);
    expect(unknownCmd.err()).toContain('Unknown command "nope"');

    const unknownFlag = createRecorder();
    expect(await runCli({ argv: ["status", "--bogus", "--json"], commands, rootDir: templateRoot, cwd: templateRoot, io: unknownFlag.io })).toBe(2);
    expect(parseJson(unknownFlag.out())).toMatchObject({
      ok: false,
      command: "status",
    });

    const invalidBooleanText = createRecorder();
    expect(await runCli({ argv: ["status", "--json=foo"], commands, rootDir: templateRoot, cwd: templateRoot, io: invalidBooleanText.io })).toBe(2);
    expect(invalidBooleanText.err()).toContain("--json");

    const invalidBooleanJson = createRecorder();
    expect(await runCli({ argv: ["--json", "status", "--json=foo"], commands, rootDir: templateRoot, cwd: templateRoot, io: invalidBooleanJson.io })).toBe(2);
    expect(parseJson(invalidBooleanJson.out())).toMatchObject({
      ok: false,
      command: "status",
      error: expect.stringContaining("--json") as string,
    });

    const invalidCommandBoolean = createRecorder();
    expect(await runCli({ argv: ["deploy", "--dry-run=foo", "--json"], commands, rootDir: templateRoot, cwd: templateRoot, io: invalidCommandBoolean.io })).toBe(2);
    expect(parseJson(invalidCommandBoolean.out())).toMatchObject({
      ok: false,
      command: "deploy",
      error: expect.stringContaining("--dry-run") as string,
    });

    const invalidHelpFlag = createRecorder();
    expect(await runCli({ argv: ["help", "--json=foo"], commands, rootDir: templateRoot, cwd: templateRoot, io: invalidHelpFlag.io })).toBe(2);
    expect(invalidHelpFlag.err()).toContain("--json");

    const failing = defineCommand({
      name: "boom",
      summary: "Throws at runtime",
      run: () => {
        throw new Error("corrupt state");
      },
    });

    const textFailure = createRecorder();
    expect(await runCli({ argv: ["boom"], commands: [failing], rootDir: templateRoot, cwd: templateRoot, io: textFailure.io })).toBe(1);
    expect(textFailure.err()).toBe("error: corrupt state\n");

    const jsonFailure = createRecorder();
    expect(await runCli({ argv: ["boom", "--json"], commands: [failing], rootDir: templateRoot, cwd: templateRoot, io: jsonFailure.io })).toBe(1);
    expect(parseJson(jsonFailure.out())).toEqual({
      ok: false,
      command: "boom",
      error: "corrupt state",
    });
  });

  test("defineCommand parses typed flags and positionals for custom levers", async () => {
    const custom = defineCommand({
      name: "echo",
      summary: "Echo input",
      flags: {
        upper: { kind: "boolean", short: "u", description: "Uppercase output" },
        prefix: { kind: "string", description: "Prefix text" },
      },
      run: ({ flags, positionals }) => {
        const joined = positionals.join(" ");
        const body = flags.upper ? joined.toUpperCase() : joined;
        const text = flags.prefix ? `${flags.prefix}:${body}` : body;
        return { ok: true, data: { text }, lines: [text] };
      },
    });

    const recorded = createRecorder();
    expect(await runCli({
      argv: ["echo", "-u", "--prefix", "ok", "hello", "world"],
      commands: [custom],
      rootDir: templateRoot,
      cwd: templateRoot,
      io: recorded.io,
    })).toBe(0);
    expect(recorded.out()).toBe("ok:HELLO WORLD\n");

    const flagValue = createRecorder();
    expect(await runCli({
      argv: ["echo", "--prefix=--help", "hi"],
      commands: [custom],
      rootDir: templateRoot,
      cwd: templateRoot,
      io: flagValue.io,
    })).toBe(0);
    expect(flagValue.out()).toBe("--help:hi\n");

    const ambiguousFlagValue = createRecorder();
    expect(await runCli({
      argv: ["echo", "--prefix", "--help", "hi"],
      commands: [custom],
      rootDir: templateRoot,
      cwd: templateRoot,
      io: ambiguousFlagValue.io,
    })).toBe(2);
    expect(ambiguousFlagValue.out()).toBe("");

    const bundledHelp = createRecorder();
    expect(await runCli({
      argv: ["echo", "-uh"],
      commands: [custom],
      rootDir: templateRoot,
      cwd: templateRoot,
      io: bundledHelp.io,
    })).toBe(0);
    expect(bundledHelp.out()).toContain("Usage: pnpm cli echo [options]");

    const passthrough = createRecorder();
    expect(await runCli({
      argv: ["echo", "--", "--help"],
      commands: [custom],
      rootDir: templateRoot,
      cwd: templateRoot,
      io: passthrough.io,
    })).toBe(0);
    expect(passthrough.out()).toBe("--help\n");

    expect(() => defineCommand({ name: "help", summary: "Reserved", run: () => ({ ok: true, data: null }) })).toThrow();
    expect(() => defineCommand({
      name: "bad",
      summary: "Reserved flag",
      flags: { json: { kind: "boolean", description: "Reserved" } },
      run: () => ({ ok: true, data: null }),
    })).toThrow();
    expect(() => defineCommand({
      name: "bad-short",
      summary: "Reserved short",
      flags: { header: { kind: "string", short: "h", description: "Reserved" } },
      run: () => ({ ok: true, data: null }),
    })).toThrow();
    await expect(runCli({
      argv: ["echo"],
      commands: [custom, custom],
      rootDir: templateRoot,
      cwd: templateRoot,
      io: createRecorder().io,
    })).rejects.toThrow(/Duplicate CLI command/);
  });

  test("executes directly on Node 26 via src/main.ts", () => {
    const stdout = execFileSync(process.execPath, [mainPath, "status", "--json"], {
      cwd: templateRoot,
      encoding: "utf8",
    });
    const parsed = parseJson(stdout) as {
      readonly ok: boolean;
      readonly command: string;
      readonly data: {
        readonly packages: readonly { readonly name: string }[];
      };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.command).toBe("status");
    expect(parsed.data.packages.map((pkg) => pkg.name)).toContain("@repo/cli");
  });

  test("the app's own dev server, as pnpm dev starts it, tells its folder only to a request from this computer that names it by an address or localhost and that no page sent", async () => {
    const appDir = path.join(templateRoot, "apps/app");
    const dev = await (await import("vite")).createServer({ root: appDir, configFile: path.join(appDir, "vite.config.ts"), logLevel: "silent", server: { host: "127.0.0.1", port: await freePort(), strictPort: true, allowedHosts: true } });
    try {
      await dev.listen();
      const devPort = (dev.httpServer?.address() as AddressInfo).port;
      const folderFor = (host: string, headers: http.OutgoingHttpHeaders = {}) => new Promise<string>((resolve, reject) => {
        http.get({ host: "127.0.0.1", port: devPort, path: "/__vibestack/app-dir", headers: { host: `${host}:${String(devPort)}`, ...headers } }, (response) => { void readText(response).then(resolve, reject); }).once("error", reject);
      });
      const answered = { localhost: await folderFor("localhost"), address: await folderFor("127.0.0.1"), rebound: await folderFor("rebind.example"), page: await folderFor("localhost", { origin: "http://localhost:1" }), fetched: await folderFor("localhost", { "sec-fetch-site": "same-site" }) };
      const told = (answer: string) => answer.includes(fs.realpathSync(appDir));
      expect({ ...answered, rebound: told(answered.rebound), page: told(answered.page), fetched: told(answered.fetched) }).toEqual({ localhost: fs.realpathSync(appDir), address: fs.realpathSync(appDir), rebound: false, page: false, fetched: false });
    } finally {
      await dev.close();
    }
  }, 120_000);

  test("a design token edit restyles the served app without a restart, a .vibe edit reaches the page as a hot update that its entry takes without running again, so the page does not reload and keeps what was typed and where focus was while the machine's state comes from the new layer, and a broken tokens.json shows as an error until it is fixed", async () => {
    const { root, app, tokens } = scratchApp();
    const { createServer } = await import("vite");
    const server = await createServer({ root: app, configFile: path.join(app, "vite.config.ts"), logLevel: "silent", server: { port: await freePort(), strictPort: true, watch: { usePolling: true, interval: 50 } } });
    try {
      await server.listen();
      const url = server.resolvedUrls?.local[0] ?? "";
      const stylesheet = async () => (await fetch(new URL("src/main.css", url))).text();
      const original = JSON.parse(fs.readFileSync(tokens, "utf8")) as { readonly color: { readonly light: Readonly<Record<string, string>> & { readonly primary: string }; readonly dark: Readonly<Record<string, string>> } };
      expect(await stylesheet()).toContain(`--primary: ${original.color.light.primary};`);

      const socket = await hmrSocket(url);
      await once(socket, "open");
      const primary = "oklch(0.45 0.2 277)";
      const fastRestyled = nextHmrMessage(
        socket,
        (message) => message.type === "custom" && message.event === "vibestack:tokens" && (message.data?.css?.includes(`--primary: ${primary};`) ?? false),
      );
      fs.writeFileSync(tokens, `${JSON.stringify({ ...original, color: { ...original.color, light: { ...original.color.light, primary } } }, null, 2)}\n`);
      await fastRestyled;
      await expect.poll(stylesheet, { timeout: 10_000 }).toContain(`--primary: ${primary};`);

      const structuralRestyled = nextHmrMessage(socket, (message) => message.updates?.some((update) => update.path === "/src/main.css") === true);
      const structural = `${JSON.stringify({
        ...original,
        color: {
          ...original.color,
          light: { ...original.color.light, primary, brand: "oklch(0.55 0.2 30)" },
          dark: { ...original.color.dark, brand: "oklch(0.75 0.18 30)" },
        },
      }, null, 2)}\n`;
      fs.writeFileSync(tokens, structural);
      await structuralRestyled;
      expect(await stylesheet()).toContain("--brand: oklch(0.55 0.2 30);");
      expect(fs.readFileSync(path.join(path.dirname(tokens), "generated/theme.css"), "utf8")).toContain("--color-brand");

      const loaded = await Promise.all(["src/main.tsx", "src/runtime.tsx", "src/ui/App.tsx", "src/host.sim.vibe"].map((module) => fetch(new URL(module, url))));
      expect(loaded.map((response) => response.status)).toEqual([200, 200, 200, 200]);
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(new URL("/demo", url).href);
        const boat = page.getByRole("button", { name: /^(Sign in to boat\.dev|Install boat)$/ });
        await expect.poll(() => boat.textContent(), { timeout: 10_000 }).toBe("Sign In");
        await page.getByRole("navigation", { name: "Areas" }).getByRole("button", { name: "Contributor" }).click();
        await page.getByLabel("Model").fill("claude-opus-4-6");
        await page.evaluate(() => Object.assign(window, { typedInto: document.activeElement }));
        const host = path.join(app, "src/host.sim.vibe");
        const rewired = nextHmrMessage(socket, (message) => message.type === "full-reload" || message.updates?.some((update) => update.path === "/src/runtime.tsx") === true);
        const applied = page.waitForEvent("console", (message) => message.text().includes("hot updated: /src/host.sim.vibe via /src/runtime.tsx"));
        fs.writeFileSync(host, fs.readFileSync(host, "utf8").replace('return known ? `/usr/local/bin/${program}` : ""', 'return known && program !== "boat" ? `/usr/local/bin/${program}` : ""'));
        expect((await rewired).updates?.filter((update) => update.path.endsWith(".tsx")).map((update) => `${update.path} takes ${update.acceptedPath ?? ""}`).sort())
          .toEqual(["/src/runtime.tsx takes /src/host.sim.vibe"]);
        await applied;
        expect(await page.evaluate(() => {
          const field = document.querySelector<HTMLInputElement>("input#contributor-model");
          return { kept: "typedInto" in window && window.typedInto === field, typed: field?.value, focused: document.activeElement === field };
        })).toEqual({ kept: true, typed: "claude-opus-4-6", focused: true });
        await page.getByRole("navigation", { name: "Areas" }).getByRole("button", { name: "Accounts" }).click();
        await expect.poll(() => boat.textContent(), { timeout: 10_000 }).toBe("Install boat");
      } finally {
        await browser.close();
      }

      const refused = nextHmrMessage(socket, (message) => message.type === "error");
      fs.writeFileSync(tokens, "{");
      await refused;
      const restored = nextHmrMessage(socket, (message) => message.updates?.some((update) => update.path === "/src/main.css") === true);
      fs.writeFileSync(tokens, structural);
      await restored;
      socket.close();
      expect(await stylesheet()).toContain("--brand: oklch(0.55 0.2 30);");
    } finally {
      await server.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  test("deploy validates conflicting flags and verifies explicit endpoints", async () => {
    for (const conflictArgv of [
      ["deploy", "--dry-run", "--destroy", "--json"],
      ["deploy", "--dry-run", "--verify", "--json"],
      ["deploy", "--destroy", "--verify", "--json"],
    ]) {
      const conflict = createRecorder();
      expect(await runCli({
        argv: conflictArgv,
        commands,
        rootDir: templateRoot,
        cwd: templateRoot,
        io: conflict.io,
      })).toBe(2);
      expect(parseJson(conflict.out())).toMatchObject({ ok: false, command: "deploy" });
    }

    for (const blankArgv of [
      ["deploy", "--stage=", "--json"],
      ["deploy", "--stage=   ", "--json"],
      ["deploy", "--verify", "--url=", "--json"],
      ["deploy", "--verify", "--url=   ", "--json"],
    ]) {
      const blank = createRecorder();
      expect(await runCli({
        argv: blankArgv,
        commands,
        rootDir: templateRoot,
        cwd: templateRoot,
        io: blank.io,
      })).toBe(2);
      expect(parseJson(blank.out())).toMatchObject({ ok: false, command: "deploy" });
    }

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end('<div id="root">ok</div>');
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    try {
      const { port } = server.address() as AddressInfo;
      const verified = createRecorder();
      expect(await runCli({
        argv: ["deploy", "--verify-only", "--url", `http://127.0.0.1:${String(port)}`, "--stage", "staging", "--json"],
        commands,
        rootDir: templateRoot,
        cwd: templateRoot,
        io: verified.io,
      })).toBe(0);
      expect(parseJson(verified.out())).toMatchObject({
        ok: true,
        command: "deploy",
        data: {
          stage: "staging",
          stageKind: "staging",
          receipt: { ok: true },
        },
      });
    } finally {
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    }

    expect(extractDeployedUrl('{"url":"https://app.slop.cash"}')).toBe("https://app.slop.cash");
    expect(extractDeployedUrl('{"outputs":{"url":"https://sloperator.example.workers.dev"}}')).toBe("https://sloperator.example.workers.dev");
    expect(extractDeployedUrl("url: https://app.slop.cash\nSee https://github.com/SlopDotCash/sloperator for notes")).toBe("https://app.slop.cash");
    expect(extractDeployedUrl("Deployed https://sloperator.example.workers.dev\nDocs: https://developers.cloudflare.com/workers\nRepo: https://github.com/SlopDotCash/sloperator")).toBe("https://sloperator.example.workers.dev");
    expect(extractDeployedUrl("Published at https://app.slop.cash\nDocs: https://alchemy.run/docs", "app.slop.cash")).toBe("https://app.slop.cash");
    expect(extractDeployedUrl("Docs: https://developers.cloudflare.com/workers\nRepo: https://github.com/SlopDotCash/sloperator")).toBeUndefined();
  });

  test("emulate and qa delegate to vibestack/emulate and vibestack/qa", async () => {
    const emulateRes = createRecorder();
    expect(await runCli({
      argv: ["emulate", "status", "--json"],
      commands,
      rootDir: templateRoot,
      cwd: templateRoot,
      io: emulateRes.io,
    })).toBe(0);
    const emulateParsed = parseJson(emulateRes.out()) as {
      readonly ok: boolean;
      readonly command: string;
      readonly data: {
        readonly ok: boolean;
        readonly entries: readonly {
          readonly service: string;
          readonly status: string;
          readonly effectiveStatus: string;
          readonly missingFiles: readonly string[];
        }[];
        readonly summary: {
          readonly total: number;
          readonly verified: number;
          readonly unverified: number;
          readonly stale: number;
        };
      };
    };
    expect(emulateParsed.ok).toBe(true);
    expect(emulateParsed.command).toBe("emulate");
    expect(emulateParsed.data.ok).toBe(true);
    expect(emulateParsed.data.entries.map((entry) => entry.service)).toEqual([
      "github", "slop", "boat", "claude", "openai", "x", "google",
    ]);
    const validStatuses = new Set(["verified", "unverified", "stale"]);
    for (const entry of emulateParsed.data.entries) {
      expect(validStatuses.has(entry.status)).toBe(true);
      expect(validStatuses.has(entry.effectiveStatus)).toBe(true);
      expect(entry.missingFiles).toEqual([]);
    }
    const countBy = (status: string) => emulateParsed.data.entries.filter((entry) => entry.effectiveStatus === status).length;
    expect(emulateParsed.data.summary).toEqual({
      total: 7,
      verified: countBy("verified"),
      unverified: countBy("unverified"),
      stale: countBy("stale"),
    });
    expect(
      emulateParsed.data.summary.verified
      + emulateParsed.data.summary.unverified
      + emulateParsed.data.summary.stale,
    ).toBe(emulateParsed.data.summary.total);

    const qaRes = createRecorder();
    expect(await runCli({
      argv: ["qa", "plan", "--all", "--json"],
      commands,
      rootDir: templateRoot,
      cwd: templateRoot,
      io: qaRes.io,
    })).toBe(0);
    const qaParsed = parseJson(qaRes.out()) as {
      readonly ok: boolean;
      readonly command: string;
      readonly data: { readonly ok: boolean; readonly summary: { readonly total: number } };
    };
    expect(qaParsed.ok).toBe(true);
    expect(qaParsed.command).toBe("qa");
    expect(qaParsed.data.ok).toBe(true);
    expect(qaParsed.data.summary.total).toBeGreaterThan(0);

    const qaSummaryRes = createRecorder();
    expect(await runCli({
      argv: ["qa", "plan", "--all", "--summary", "--json"],
      commands,
      rootDir: templateRoot,
      cwd: templateRoot,
      io: qaSummaryRes.io,
    })).toBe(0);
    const qaSummaryParsed = parseJson(qaSummaryRes.out()) as {
      readonly ok: boolean;
      readonly data: { readonly stories?: unknown; readonly selectedStoryIds?: readonly string[] };
    };
    expect(qaSummaryParsed.ok).toBe(true);
    expect(qaSummaryParsed.data.stories).toBeUndefined();
    expect(Array.isArray(qaSummaryParsed.data.selectedStoryIds)).toBe(true);
  });

  test("preserves repeated multiple flags for --header and --ignore-key in emulate", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-emulate-multi-"));
    const seenHeaders: Record<string, string | undefined>[] = [];
    const liveServer = http.createServer((req, res) => {
      seenHeaders.push({
        a: typeof req.headers["x-first"] === "string" ? req.headers["x-first"] : undefined,
        b: typeof req.headers["x-second"] === "string" ? req.headers["x-second"] : undefined,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "live-1", volatileA: "one", volatileB: 1, stable: true }));
    });
    const emuServer = http.createServer((req, res) => {
      seenHeaders.push({
        a: typeof req.headers["x-first"] === "string" ? req.headers["x-first"] : undefined,
        b: typeof req.headers["x-second"] === "string" ? req.headers["x-second"] : undefined,
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "emu-1", volatileA: 999, volatileB: "two", stable: true }));
    });
    await Promise.all([
      new Promise<void>((resolve) => { liveServer.listen(0, "127.0.0.1", resolve); }),
      new Promise<void>((resolve) => { emuServer.listen(0, "127.0.0.1", resolve); }),
    ]);
    try {
      const livePort = (liveServer.address() as AddressInfo).port;
      const emuPort = (emuServer.address() as AddressInfo).port;
      const captureFile = "captures/multi.json";
      const captureRec = createRecorder();
      expect(await runCli({
        argv: [
          "emulate",
          "capture",
          "--service",
          "demo",
          "--url",
          `http://127.0.0.1:${String(livePort)}/v1/check`,
          "--header",
          "X-First: alpha",
          "--header",
          "X-Second: beta",
          "--out",
          captureFile,
          "--json",
        ],
        commands,
        rootDir: tmpDir,
        cwd: tmpDir,
        io: captureRec.io,
      })).toBe(0);
      expect(seenHeaders[0]).toEqual({ a: "alpha", b: "beta" });

      const verifyRec = createRecorder();
      expect(await runCli({
        argv: [
          "emulate",
          "verify",
          "--service",
          "demo",
          "--capture",
          captureFile,
          "--emulator-url",
          `http://127.0.0.1:${String(emuPort)}`,
          "--path",
          "/v1/check",
          "--header",
          "X-First: gamma",
          "--header",
          "X-Second: delta",
          "--ignore-key",
          "volatileA",
          "--ignore-key",
          "volatileB",
          "--json",
        ],
        commands,
        rootDir: tmpDir,
        cwd: tmpDir,
        io: verifyRec.io,
      })).toBe(0);
      expect(seenHeaders[1]).toEqual({ a: "gamma", b: "delta" });
      expect(parseJson(verifyRec.out())).toMatchObject({ ok: true, command: "emulate", data: { ok: true } });
    } finally {
      await Promise.all([
        new Promise<void>((resolve) => { liveServer.close(() => { resolve(); }); }),
        new Promise<void>((resolve) => { emuServer.close(() => { resolve(); }); }),
      ]);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
