import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export interface ResolvedBin {
  readonly command: string;
  readonly prefixArgs: readonly string[];
  readonly shell?: boolean;
}

const JS_BIN_EXT = /\.(?:[cm]?js|ts)$/;
const WIN_SHIM_EXT = /\.(?:cmd|bat)$/i;

function runnableBin(candidate: string): boolean {
  try {
    if (!fs.statSync(candidate).isFile()) return false;
    if (process.platform === "win32") return true;
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch {
      // A shim that resolves to a JS entry still runs through Node below.
      return JS_BIN_EXT.test(fs.realpathSync(candidate));
    }
  } catch {
    return false;
  }
}

export function findBin(rootDir: string, name: string): string | undefined {
  const file = process.platform === "win32" ? `${name}.cmd` : name;
  for (let dir = path.resolve(rootDir); ; ) {
    const candidate = path.join(dir, "node_modules", ".bin", file);
    if (runnableBin(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

function readPackageBin(manifestPath: string, pkgName: string, binName: string): string | undefined {
  try {
    const req = createRequire(manifestPath);
    const pkgJsonPath = req.resolve(`${pkgName}/package.json`);
    const pkg = readJsonRecord(pkgJsonPath);
    const bin = pkg?.bin;
    const rel = typeof bin === "string"
      ? bin
      : typeof bin === "object" && bin !== null && !Array.isArray(bin)
        ? (bin as Record<string, unknown>)[binName]
        : undefined;
    if (typeof rel === "string" && rel.length > 0) {
      const entry = path.resolve(path.dirname(pkgJsonPath), rel);
      if (fs.existsSync(entry)) return entry;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function resolvePackageBin(rootDir: string, pkgName: string, binName: string): string | undefined {
  for (let dir = path.resolve(rootDir); ; ) {
    const manifestPath = path.join(dir, "package.json");
    if (fs.existsSync(manifestPath)) {
      const entry = readPackageBin(manifestPath, pkgName, binName);
      if (entry !== undefined) return entry;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export function resolveBinCommand(rootDir: string, name: string, pkgName?: string): ResolvedBin | undefined {
  const bin = findBin(rootDir, name);
  if (bin !== undefined && !WIN_SHIM_EXT.test(bin)) {
    try {
      const real = fs.realpathSync(bin);
      if (JS_BIN_EXT.test(real)) return { command: process.execPath, prefixArgs: [real] };
    } catch {
      return { command: bin, prefixArgs: [] };
    }
    return { command: bin, prefixArgs: [] };
  }
  if (pkgName !== undefined) {
    const entry = resolvePackageBin(rootDir, pkgName, name);
    if (entry !== undefined) return { command: process.execPath, prefixArgs: [entry] };
  }
  if (bin !== undefined) return { command: bin, prefixArgs: [], shell: true };
  return undefined;
}

export function readJsonRecord(filePath: string): Record<string, unknown> | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
    return parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
