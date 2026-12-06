import { defineLazyCommand, type RegisteredCommand } from "../runner.ts";
import { statusCommand } from "./status.ts";

const deployCommand = defineLazyCommand({
  name: "deploy",
  summary: "Plan, deploy, verify, or destroy Cloudflare infrastructure via Alchemy",
  usage: "pnpm cli deploy [--stage <name>] [--dry-run] [--verify] [--destroy] [--url <url>] [--json]",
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
      description: "Verify live HTTP endpoints after deploy (or verify --url directly)",
    },
    destroy: {
      kind: "boolean",
      description: "Destroy resources for the target stage",
    },
    url: {
      kind: "string",
      description: "Explicit base URL to verify when running --verify",
    },
  },
  load: async () => (await import("./deploy.ts")).runDeploy,
});

const deviceCommand = defineLazyCommand({
  name: "device",
  summary: "Serve the app on the local network with hot reload, and print a QR code for a phone",
  usage: "pnpm cli device [--app <path>] [--port <number>] [--host <address>] [--ios] [--android] [--capacitor] [--target <device>] [--https] [--json]",
  flags: {
    app: {
      kind: "string",
      short: "a",
      description: "App package to serve (defaults to apps/app)",
    },
    port: {
      kind: "string",
      short: "p",
      description: "Port to serve on, and no other (defaults to the app's Vite port, or the next free one)",
    },
    host: {
      kind: "string",
      description: "IPv4 address to serve on (defaults to every network address, Wi-Fi and Ethernet listed first)",
    },
    ios: {
      kind: "boolean",
      description: "Open the app in an iOS Simulator, booting one if none is",
    },
    android: {
      kind: "boolean",
      description: "Open the app in an Android emulator, or a phone attached over USB, booting the only AVD if none is attached",
    },
    capacitor: {
      kind: "boolean",
      description: "Launch via Capacitor native shell with an ephemeral dev server config (composable with --ios / --android)",
    },
    target: {
      kind: "string",
      description: "The simulator's name or UDID, or the AVD's name or adb serial, to open with --ios or --android",
    },
    https: {
      kind: "boolean",
      description: "Serve over HTTPS with a self-signed certificate, for what a phone's browser allows only on a secure page",
    },
  },
  load: async () => (await import("./device.ts")).runDevice,
});

const emulateCommand = defineLazyCommand({
  name: "emulate",
  summary: "Audit external services, check emulator verification status, capture real API shapes, or verify parity",
  usage: "pnpm cli emulate <audit|status|capture|verify> [options] [--json]",
  flags: {
    manifest: {
      kind: "string",
      description: "Path to emulator manifest (defaults to emulators/manifest.json)",
    },
    "strict-verified": {
      kind: "boolean",
      description: "Fail status if any emulator is unverified or stale",
    },
    service: {
      kind: "string",
      description: "Service name for capture or verify",
    },
    url: {
      kind: "string",
      description: "Live API URL for capture",
    },
    method: {
      kind: "string",
      description: "HTTP method for capture or verify",
    },
    header: {
      kind: "string",
      multiple: true,
      description: "HTTP header in Key: Value format for capture or verify",
    },
    body: {
      kind: "string",
      description: "JSON or text request body for capture or verify",
    },
    out: {
      kind: "string",
      description: "Output file path for redacted capture",
    },
    capture: {
      kind: "string",
      description: "Path to redacted real-API capture file for verify",
    },
    "emulator-url": {
      kind: "string",
      description: "Local emulator URL for verify",
    },
    path: {
      kind: "string",
      description: "Request path override on the emulator for verify",
    },
    "allow-extra-keys": {
      kind: "boolean",
      description: "Allow extra keys in emulator responses during verify",
    },
    "ignore-key": {
      kind: "string",
      multiple: true,
      description: "Response key to ignore during shape diffing",
    },
  },
  load: async () => (await import("./emulate.ts")).runEmulate,
});

const qaCommand = defineLazyCommand({
  name: "qa",
  summary: "Plan, run, record, or inspect cached story-driven QA over spec/**/*.md stories",
  usage: "pnpm cli qa <plan|run|record|status|clean> [options] [--json]",
  flags: {
    changed: {
      kind: "boolean",
      description: "Scope QA to stories affected by uncommitted or branch changes",
    },
    base: {
      kind: "string",
      description: "Base git ref for computing changed files",
    },
    story: {
      kind: "string",
      description: "Filter or select a story by id, slug, or title query",
    },
    all: {
      kind: "boolean",
      description: "Select every story regardless of changed files",
    },
    "no-cache": {
      kind: "boolean",
      description: "Run selected story tests without reusing cached QA receipts",
    },
    summary: {
      kind: "boolean",
      description: "Omit the full per-story list from qa plan, run, or status output",
    },
    status: {
      kind: "string",
      description: "Receipt status (pass or fail) for qa record",
    },
    evidence: {
      kind: "string",
      description: "Evidence bundle path for qa record",
    },
    note: {
      kind: "string",
      description: "Short note for qa record",
    },
    branch: {
      kind: "string",
      description: "Branch name override for QA receipts",
    },
  },
  load: async () => (await import("./qa.ts")).runQa,
});

export const commands: readonly RegisteredCommand[] = [
  statusCommand,
  deployCommand,
  deviceCommand,
  emulateCommand,
  qaCommand,
];
