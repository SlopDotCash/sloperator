import fs from "node:fs";
import path from "node:path";
import { defineCommand } from "../runner.ts";
import { readJsonRecord } from "../workspace.ts";

interface PackageSummary {
  readonly name: string;
  readonly path: string;
  readonly scripts: readonly string[];
  readonly hasGen: boolean;
}

interface WorkspaceStatus {
  readonly project: string;
  readonly rootGen: boolean;
  readonly specs: readonly string[];
  readonly packages: readonly PackageSummary[];
}

function readScriptNames(manifest: Record<string, unknown>): readonly string[] {
  const scripts = manifest.scripts;
  if (typeof scripts !== "object" || scripts === null || Array.isArray(scripts)) return [];
  return Object.keys(scripts).sort();
}

function normalizeRelPath(raw: string): string {
  return raw.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

function readSpecConfig(rootDir: string): { readonly dir: string; readonly exclude: readonly string[] } {
  const config = readJsonRecord(path.join(rootDir, "vibestack.json"));
  const spec = config?.spec;
  if (typeof spec !== "object" || spec === null || Array.isArray(spec)) {
    return { dir: "spec", exclude: [] };
  }
  const specRecord = spec as Record<string, unknown>;
  const rawDir = typeof specRecord.dir === "string" ? normalizeRelPath(specRecord.dir) : "";
  const dir = rawDir.length > 0 ? rawDir : "spec";
  const exclude = Array.isArray(specRecord.exclude)
    ? specRecord.exclude
      .filter((entry): entry is string => typeof entry === "string")
      .map(normalizeRelPath)
      .filter((entry) => entry.length > 0)
    : [];
  return { dir, exclude };
}

function isExcludedSpec(relPosix: string, dir: string, exclude: readonly string[]): boolean {
  const full = `${dir}/${relPosix}`;
  return exclude.some((entry) => (
    relPosix === entry
    || relPosix.startsWith(`${entry}/`)
    || full === entry
    || full.startsWith(`${entry}/`)
  ));
}

function listSpecs(rootDir: string): readonly string[] {
  const { dir, exclude } = readSpecConfig(rootDir);
  const specDir = path.join(rootDir, dir);
  if (!fs.existsSync(specDir)) return [];
  return fs
    .globSync("**/*.md", { cwd: specDir })
    .map((rel) => rel.split(path.sep).join("/"))
    .filter((rel) => !isExcludedSpec(rel, dir, exclude))
    .map((rel) => `${dir}/${rel}`)
    .sort();
}

function stripYamlComment(line: string): string {
  let quote: "'" | '"' | undefined;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (quote !== undefined) {
      if (ch === "\\" && quote === '"') {
        index += 1;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "#" && (index === 0 || /\s/.test(line[index - 1]))) {
      return line.slice(0, index);
    }
  }
  return line;
}

function splitFlowEntries(flow: string): string[] {
  const entries: string[] = [];
  let quote: "'" | '"' | undefined;
  let depth = 0;
  let start = 0;
  for (let index = 0; index < flow.length; index += 1) {
    const ch = flow[index];
    if (quote !== undefined) {
      if (ch === "\\" && quote === '"') index += 1;
      else if (ch === quote) quote = undefined;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "{" || ch === "[") depth += 1;
    else if (ch === "}" || ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      entries.push(flow.slice(start, index));
      start = index + 1;
    }
  }
  entries.push(flow.slice(start));
  return entries;
}

function readWorkspacePatterns(rootDir: string): readonly string[] {
  const workspaceFile = path.join(rootDir, "pnpm-workspace.yaml");
  if (!fs.existsSync(workspaceFile)) return ["apps/*", "packages/*"];
  const content = fs.readFileSync(workspaceFile, "utf8");
  const patterns: string[] = [];
  let inPackages = false;
  for (const rawLine of content.split(/\r?\n/)) {
    const stripped = stripYamlComment(rawLine);
    if (!inPackages) {
      const inline = /^packages\s*:\s*\[([^\]]*)\]\s*$/.exec(stripped);
      if (inline) {
        for (const entry of splitFlowEntries(inline[1])) {
          const value = entry.trim().replace(/^["']|["']$/g, "");
          if (value.length > 0) patterns.push(value);
        }
        break;
      }
      if (/^packages\s*:\s*$/.test(stripped)) inPackages = true;
      continue;
    }
    if (/^\S/.test(stripped)) break;
    const item = /^\s*-\s+(.+?)\s*$/.exec(stripped);
    if (!item) continue;
    const value = item[1].replace(/^["']|["']$/g, "");
    if (value.length > 0) patterns.push(value);
  }
  return patterns.length > 0 ? patterns : ["apps/*", "packages/*"];
}

function listWorkspacePackages(rootDir: string): readonly PackageSummary[] {
  const patterns = readWorkspacePatterns(rootDir);
  const includes = patterns.filter((pattern) => !pattern.startsWith("!"));
  const excludes = patterns.filter((pattern) => pattern.startsWith("!")).map((pattern) => pattern.slice(1));
  const matched = new Set<string>();
  for (const pattern of includes) {
    for (const rel of fs.globSync(pattern, { cwd: rootDir, exclude: excludes })) {
      const normalized = rel.split(path.sep).join("/").replace(/\/+$/, "");
      if (normalized.length > 0 && normalized !== ".") matched.add(normalized);
    }
  }
  const results: PackageSummary[] = [];
  for (const relPath of [...matched].sort((a, b) => a.localeCompare(b))) {
    const pkgDir = path.join(rootDir, relPath);
    if (!fs.statSync(pkgDir, { throwIfNoEntry: false })?.isDirectory()) continue;
    const manifest = readJsonRecord(path.join(pkgDir, "package.json"));
    if (!manifest) continue;
    const name = typeof manifest.name === "string" && manifest.name.length > 0 ? manifest.name : relPath;
    results.push({
      name,
      path: relPath,
      scripts: readScriptNames(manifest),
      hasGen: fs.existsSync(path.join(pkgDir, "gen")),
    });
  }
  return results;
}

function formatStatus(status: WorkspaceStatus): readonly string[] {
  const nameWidth = Math.max(7, ...status.packages.map((pkg) => pkg.name.length)) + 2;
  const pathWidth = Math.max(4, ...status.packages.map((pkg) => pkg.path.length)) + 2;
  const lines = [
    `${status.project}  specs:${String(status.specs.length)}  packages:${String(status.packages.length)}  gen:${status.rootGen ? "present" : "absent"}`,
  ];
  for (const pkg of status.packages) {
    const scripts = pkg.scripts.length > 0 ? pkg.scripts.join(", ") : "-";
    lines.push(`  ${pkg.name.padEnd(nameWidth)}${pkg.path.padEnd(pathWidth)}[${scripts}]`);
  }
  return lines;
}

export const statusCommand = defineCommand({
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
  run: ({ flags, positionals }, ctx) => {
    if (positionals.length > 0) {
      return {
        ok: false,
        message: `Unexpected positional argument(s): ${positionals.join(" ")}.`,
        exitCode: 2,
      };
    }
    const rootManifest = readJsonRecord(path.join(ctx.rootDir, "package.json"));
    const project = typeof rootManifest?.name === "string" ? rootManifest.name : path.basename(ctx.rootDir);
    const allPackages = listWorkspacePackages(ctx.rootDir);
    const packages = flags.package
      ? allPackages.filter((pkg) => pkg.name === flags.package || pkg.path === flags.package)
      : allPackages;

    if (flags.package && packages.length === 0) {
      const available = allPackages.map((pkg) => pkg.name).join(", ") || "none";
      return {
        ok: false,
        message: `Unknown workspace package "${flags.package}". Available: ${available}.`,
        exitCode: 2,
      };
    }

    const data: WorkspaceStatus = {
      project,
      rootGen: fs.existsSync(path.join(ctx.rootDir, "gen")),
      specs: listSpecs(ctx.rootDir),
      packages,
    };
    return { ok: true, data, lines: formatStatus(data) };
  },
});
