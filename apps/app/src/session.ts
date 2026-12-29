// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"; spec/app/traces/index.md, "Every kept trace is cleaned, whether or not it will be stored"
const cleanerVersion = "slop-session-cleaner-1";
const sessionFormat = "slop-session-v1";
const rulesUrl = "https://slop.cash/protocol/private-trace-v4.md";
export const sessionContentType = "application/x-ndjson";
const limitBytes = 8 * 1024 * 1024;

const osiLicences = new Set([
  "MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MPL-2.0", "GPL-2.0", "GPL-2.0-only", "GPL-2.0-or-later", "GPL-3.0", "GPL-3.0-only", "GPL-3.0-or-later",
  "LGPL-2.1", "LGPL-2.1-only", "LGPL-2.1-or-later", "LGPL-3.0", "LGPL-3.0-only", "LGPL-3.0-or-later", "AGPL-3.0", "AGPL-3.0-only", "AGPL-3.0-or-later", "EPL-2.0", "Unlicense", "0BSD", "Zlib", "BSL-1.0",
]);

type Kind = "user" | "assistant" | "tool_call" | "tool_result";

interface Item {
  readonly kind: Kind;
  readonly t?: unknown;
  readonly cwd?: string;
  readonly text?: string;
  readonly tool?: unknown;
  readonly args?: unknown;
  readonly callId?: unknown;
  readonly failed?: boolean;
}

interface Call {
  readonly name: unknown;
  readonly input: unknown;
}

interface Step {
  kind: Kind;
  t?: string;
  text?: string;
  tool?: string;
  args?: unknown;
  path?: string;
  cwd?: string;
  call?: Call;
  failed?: boolean;
  redactArgs?: boolean;
  redactSource?: boolean;
  redactOutside?: boolean;
}

type Source = "client-file" | "agent-written";
type Client = "claude-code" | "codex";

interface Session {
  readonly source: Source;
  readonly detectedClient: Client | null;
  readonly steps: readonly Step[];
}

export interface Checkout {
  readonly root: string;
  readonly tracked: readonly string[] | null;
  readonly others: readonly string[] | null;
  readonly ignored: readonly string[] | null;
  readonly licence: string | null;
}

interface Known {
  readonly strings: readonly string[];
  readonly capped: boolean;
}

interface Identity {
  readonly client: string;
  readonly clientVersion: string;
  readonly provider: string;
  readonly model: string;
  readonly repository: string;
  readonly startCommit: string | null;
  readonly endCommit: string | null;
}

interface Mac {
  readonly homeDir: string;
  readonly userName: string;
  readonly env: Readonly<Record<string, string>>;
}

type Counts = Record<string, number>;

const credential = "[REDACTED:CREDENTIAL]";
const sourceMarker = "[REDACTED:SOURCE]";
const localPath = "[REDACTED:LOCAL_PATH]";
const outsideRepo = "[REDACTED:OUTSIDE_REPO]";
const checkoutAlias = "/checkout";

const byte = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";

const secretShapes = [
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
  /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}(?![A-Za-z0-9])/g,
  /github_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}/g,
  /\bshp(?:at|ss|ca|pa|wa)_[0-9a-f]{32,}/g,
  /\bsq0atp-[\w-]{22,}/g,
  /\br8_[0-9A-Za-z_-]{37,}/g,
  /\bpplx-[A-Za-z0-9]{48,}/g,
  /\bxai-[0-9A-Za-z_]{80,}/g,
  /\bnvapi-[A-Za-z0-9_-]{64,}/g,
  /\bya29\.[A-Za-z0-9_-]{100,}/g,
  /\b[0-9a-f]{32}-us\d{1,2}\b/g,
  /\bntn_[0-9]{11}[A-Za-z0-9]{35,}/g,
  /\blin_api_[A-Za-z0-9]{40,}/g,
  /\bdckr_(?:pat|oat)_[A-Za-z0-9_-]{27,}/g,
  /\bhv[bs][._][A-Za-z0-9_-]{24,}/g,
  /\bglc_[A-Za-z0-9+/=]{32,}/g,
  /\bpat[A-Za-z0-9]{14}\.[0-9a-f]{64,}/g,
  /\bsntryu_[0-9a-f]{64,}/g,
  /\bsntrys_[A-Za-z0-9+/=]+_[A-Za-z0-9+/]{43,}/g,
  /(?<![1-9A-HJ-NP-Za-km-z])[5KL][1-9A-HJ-NP-Za-km-z]{50,51}(?![1-9A-HJ-NP-Za-km-z])/g,
  /\b(?:xox[abprs]|xapp)-[A-Za-z0-9-]{10,}/g,
  /\b[MNO][A-Za-z0-9_-]{22,27}\.[A-Za-z0-9_-]{5,7}\.[A-Za-z0-9_-]{26,40}(?![A-Za-z0-9_-])/g,
  /(?<!\d)\d{8,10}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/g,
  /\b(?:glpat-|GOCSPX-|whsec_)[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g,
  /\b(?:hf_|npm_|gsk_|dop_v1_)[A-Za-z0-9_-]{30,}(?![A-Za-z0-9_-])/g,
  /\bpul-[a-f0-9]{32,}\b/g,
  /\bpypi-[A-Za-z0-9_-]{40,}(?![A-Za-z0-9_-])/g,
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,64}\.[A-Za-z0-9_-]{16,64}(?![A-Za-z0-9_-])/g,
  new RegExp(`\\[\\s*${byte}(?:\\s*,\\s*${byte}){31}(?:(?:\\s*,\\s*${byte}){32})?\\s*\\]`, "g"),
  /(?<![\w.])[0-9a-f]{32}\.[A-Za-z0-9]{16}(?![\w.])/g,
  /\bsuiprivkey1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{40,}/g,
  /\bAAAA[A-Za-z0-9_-]{7}:APA91b[A-Za-z0-9_-]{100,}/g,
  /\b(?:mnemonic|seed phrase|recovery phrase)\b\s*[:=]\s*(?:[a-z]{3,8}\s+){11,23}[a-z]{3,8}\b/gi,
  /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{0,40}(?:api[_-]?key|account[_-]?key|secret|token|passw(?:or)?d|private[_-]?key)[A-Za-z0-9_-]{0,40}["']?\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{12,}/gi,
  /(?<!-)--[A-Za-z0-9_-]{0,40}(?:api[_-]?key|account[_-]?key|secret|token|passw(?:or)?d|private[_-]?key)[A-Za-z0-9_-]{0,40}\s+["']?[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b[A-Za-z0-9]{4,32}\.atlasv1\.[A-Za-z0-9_-]{40,}/g,
  /\bATATT[A-Za-z0-9+/=_-]{40,}/g,
  /\bNRAK-[A-Za-z0-9]{24,40}/g,
  /\bpat-[a-z]{2}[0-9]{1,2}-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g,
  /\bdapi[a-z0-9]{32}\b/g,
  /\bsbp_[A-Za-z0-9]{32,}/g,
  /\bcs_[A-Za-z0-9]{40,}/g,
  /\bglsa_[A-Za-z0-9_]{16,}/g,
];
const keyBytes = [/\b0x[0-9a-fA-F]{64}\b/g, /(?<![0-9A-Za-z])[1-9A-HJ-NP-Za-km-z]{86,88}(?![0-9A-Za-z])/g];
const publicBytesLabel = /(?<![\w$])(?<name>[\w$-]*?)(?:tx(?:n|id)?|transaction|block|bytes32|signature|sig|hash|digest|root|topic|keccak256|sha256|sha3-?256|blake2s)(?:[_-]?(?:hash|sig|signature|id))?(?:es|s)?\d?(?![\w$-])(?:\((?:[^()]|\([^()]*\)){0,80}\))?["'`]?(?<open>[^\w]{1,80})$/i;
const publicBytesRun = /^(?:[ \t,"'`|]|\b(?:and|or)\b)*$/;
const publicBytesListRun = /^[\s,"'`|[\]]*$/;
const publicLookback = 200;
const solidityBytes32 = /\bbytes32(?:\s+(?:public|private|internal|constant|immutable)){0,4}\s+([A-Za-z_$][\w$]*)\s*=\s*$/i;
const keyName = /key|secret|seed|mnemonic|priv|signer|wallet|\bpk\b|\bsk\b/i;

function depthAfter(text: string, start: number): number | null {
  let depth = start;
  for (const ch of text) {
    if (ch === "[") depth += 1;
    else if (ch === "]" && depth > 0 && --depth === 0) return null;
  }
  return depth;
}

function isLabelledPublic(text: string, offset: number): number | null {
  const before = text.slice(Math.max(0, offset - publicLookback), offset);
  const label = publicBytesLabel.exec(before);
  if (label !== null) return keyName.test(label.groups?.name ?? "") ? null : depthAfter(label.groups?.open ?? "", 0);
  const declaration = solidityBytes32.exec(before);
  return declaration !== null && !keyName.test(declaration[1] ?? "") ? 0 : null;
}

function runDepth(gap: string, depth: number): number | null {
  if (gap.length > publicLookback || !(depth > 0 ? publicBytesListRun : publicBytesRun).test(gap)) return null;
  return depthAfter(gap, depth);
}

const urlCredentials = /((?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,30}:\/\/)(?:[^\s/@:]*:[^\s/@]+|[^\s/@:]{16,})@/gi;
const rpcUrlKey = /\b(alchemy\.com\/v2\/)[A-Za-z0-9_-]{32}(?![A-Za-z0-9_-])/gi;
const incomingWebhookUrl = /\b((?:hooks\.slack\.com\/(?:actions|services|triggers|workflows)|(?:discord|discordapp)\.com\/api(?:\/v\d+)?\/webhooks|hooks\.zapier\.com\/hooks\/catch)\/)[A-Za-z0-9/_-]+/gi;

const safeAbsolute = new Set(["/dev/null", "/dev/stdout", "/dev/stderr"]);
const absolutePath = /(?<![\w./:~@%-])\/(?:[\w.@+~-]+\/)+[\w.@+~-]+/g;
const tildePath = /(?<![\w./:~@%-])~\/[\w.@+~/-]*/g;
const windowsPath = /(?<![\w])[A-Za-z]:[\\/][^\s"'`<>|*?]*|(?<![\w\\])\\\\[\w.$-]+\\[^\s"'`<>|*?]*/g;
const contentTool = /edit|write|patch|create|replace/i;
const pathKeys = ["file_path", "path", "filePath", "notebook_path", "filename", "file"];

function bump(counts: Counts, key: string, n = 1): void {
  if (n > 0) counts[key] = (counts[key] ?? 0) + n;
}

const forwardSlashes = (p: string): string => p.replace(/\\/g, "/");

function resolved(p: string): string {
  const parts: string[] = [];
  for (const segment of p.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return `/${parts.join("/")}`;
}

function baseName(p: string): string {
  return p.replace(/\/+$/, "").split("/").pop() ?? "";
}

function expandTilde(p: string, homeDir: string): string {
  if (p === "~") return homeDir || p;
  return p.startsWith("~/") && homeDir ? `${homeDir}/${p.slice(2)}` : p;
}

function normalise(p: string, repoRoot: string, homeDir: string): string {
  const flat = forwardSlashes(expandTilde(p, homeDir));
  const root = forwardSlashes(repoRoot);
  return forwardSlashes(resolved(flat.startsWith("/") || /^[A-Za-z]:\//.test(flat) ? flat : `${root}/${flat}`));
}

function insideRepo(abs: string, repoRoot: string): boolean {
  const repo = normalise(repoRoot, "/", "");
  return abs === repo || abs.startsWith(`${repo}/`);
}

function isOutside(p: string, repoRoot: string, homeDir: string): boolean {
  return !insideRepo(normalise(p, repoRoot, homeDir), repoRoot);
}

function* strings(value: unknown): Generator<string> {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const each of value) yield* strings(each);
  else if (value !== null && typeof value === "object")
    for (const [key, each] of Object.entries(value)) {
      yield key;
      yield* strings(each);
    }
}

function hasOutsidePath(value: unknown, repoRoot: string, homeDir: string): boolean {
  for (const s of strings(value)) {
    for (const m of s.matchAll(absolutePath)) {
      if (safeAbsolute.has(m[0])) continue;
      if (isOutside(m[0], repoRoot, homeDir)) return true;
    }
    for (const re of [tildePath, windowsPath]) for (const m of s.matchAll(re)) if (isOutside(m[0], repoRoot, homeDir)) return true;
  }
  return false;
}

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((each) => mapStrings(each, fn));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, each]) => [fn(key), mapStrings(each, fn)]));
  return value;
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function makeKnownMatcher(list: readonly string[]): ((s: string, onHit: () => void) => string) | null {
  const byPrefix = new Map<string, string[]>();
  const first = new Uint8Array(65536);
  for (const k of list) {
    if (k.length < 8) continue;
    const p = k.slice(0, 8);
    byPrefix.set(p, [...(byPrefix.get(p) ?? []), k]);
    first[k.charCodeAt(0)] = 1;
  }
  for (const each of byPrefix.values()) each.sort((a, b) => b.length - a.length);
  if (byPrefix.size === 0) return null;
  return (s, onHit) => {
    let parts: string[] | null = null;
    let last = 0;
    for (let i = 0; i <= s.length - 8; i++) {
      if (first[s.charCodeAt(i)] === 0) continue;
      const hit = byPrefix.get(s.slice(i, i + 8))?.find((k) => s.startsWith(k, i));
      if (hit === undefined) continue;
      parts ??= [];
      parts.push(s.slice(last, i), credential);
      last = i + hit.length;
      i = last - 1;
      onHit();
    }
    return parts === null ? s : parts.join("") + s.slice(last);
  };
}

const genericHomeNames = new Set(["home", "root", "user", "users", "tmp", "var", "private"]);

interface Context extends Mac {
  readonly repoRoot: string;
  readonly keepRepoFiles: boolean;
  readonly isRepoFile: (abs: string) => boolean;
  readonly knownSecrets: readonly string[];
}

function makeStringCleaner(ctx: Context, counts: Counts): (text: string) => string {
  const known = makeKnownMatcher(ctx.knownSecrets);
  const values = [...new Set(Object.values(ctx.env).filter((v) => v.length >= 8 && !v.startsWith("/") && !v.startsWith("~") && v !== ctx.userName && v !== ctx.homeDir))].sort((a, b) => b.length - a.length);
  const repo = normalise(ctx.repoRoot, "/", "");
  const home = ctx.homeDir.replace(/\/+$/, "");
  const homeSlug = home && home !== "/" ? new RegExp(`${escapeRegExp(home.replace(/[^A-Za-z0-9]/g, "-"))}(?![A-Za-z0-9])`, "g") : null;
  const names = [...new Set([ctx.userName, baseName(home)].filter((n) => n.length >= 3 && !genericHomeNames.has(n)))];
  const user = names.length > 0 ? new RegExp(`(?<![A-Za-z0-9])(?:${names.map(escapeRegExp).join("|")})(?![A-Za-z0-9])`, "g") : null;
  const local = (): string => {
    bump(counts, "LOCAL_PATH");
    return localPath;
  };
  const repoRelative = (p: string): string => {
    const n = normalise(p, repo, home);
    if (n === repo) return ".";
    if (n.startsWith(`${repo}/`)) return n.slice(repo.length + 1);
    return p;
  };
  return (text) => {
    let s = text.replace(absolutePath, repoRelative).replace(windowsPath, repoRelative);
    if (home && home !== "/") {
      const parts = s.split(home);
      if (parts.length > 1) {
        bump(counts, "LOCAL_PATH", parts.length - 1);
        s = parts.join(localPath);
      }
    }
    if (homeSlug) s = s.replace(homeSlug, local);
    for (const v of values) {
      const parts = s.split(v);
      if (parts.length > 1) {
        bump(counts, "CREDENTIAL", parts.length - 1);
        s = parts.join(credential);
      }
    }
    if (known) s = known(s, () => bump(counts, "CREDENTIAL"));
    for (const re of secretShapes) {
      s = s.replace(re, () => {
        bump(counts, "CREDENTIAL");
        return credential;
      });
    }
    for (const re of keyBytes) {
      let publicEnd = -1;
      let publicDepth = 0;
      const scanned = s;
      s = s.replace(re, (value: string, offset: number) => {
        const depth = publicEnd < 0 ? null : runDepth(scanned.slice(publicEnd, offset), publicDepth);
        const open = depth === null ? isLabelledPublic(scanned, offset) : depth;
        if (open !== null) {
          publicEnd = offset + value.length;
          publicDepth = open;
          return value;
        }
        publicEnd = -1;
        bump(counts, "CREDENTIAL");
        return credential;
      });
    }
    s = s.replace(urlCredentials, (_m: string, scheme: string) => {
      bump(counts, "CREDENTIAL");
      return `${scheme}${credential}@`;
    });
    s = s.replace(incomingWebhookUrl, (_m: string, prefix: string) => {
      bump(counts, "CREDENTIAL");
      return `${prefix}${credential}`;
    });
    s = s.replace(rpcUrlKey, (_m: string, prefix: string) => {
      bump(counts, "CREDENTIAL");
      return `${prefix}${credential}`;
    });
    if (user) s = s.replace(user, local);
    return s;
  };
}

function keepsSource(p: string, ctx: Context): boolean {
  if (!ctx.keepRepoFiles) return false;
  const abs = normalise(p, ctx.repoRoot, ctx.homeDir);
  return insideRepo(abs, ctx.repoRoot) && ctx.isRepoFile(abs);
}

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

function dropContent(args: unknown, ctx: Context, counts: Counts): unknown {
  if (!isRecord(args)) return args;
  const target = Object.entries(args).find(([k, v]) => pathKeys.includes(k) && typeof v === "string");
  if (target && typeof target[1] === "string" && keepsSource(target[1], ctx)) return args;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (pathKeys.includes(k) || v === undefined || v === null) out[k] = v;
    else {
      out[k] = sourceMarker;
      bump(counts, "SOURCE");
    }
  }
  return out;
}

function redactArgValues(args: unknown, counts: Counts): unknown {
  if (!isRecord(args)) {
    bump(counts, "SOURCE");
    return sourceMarker;
  }
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(args)) {
    out[k] = sourceMarker;
    bump(counts, "SOURCE");
  }
  return out;
}

export interface Line {
  t?: string;
  kind: Kind;
  text?: string;
  tool?: string;
  args?: unknown;
  path?: string;
}

export function isLine(value: unknown): value is Line {
  return isRecord(value) && isKind(value.kind) && ["t", "text", "tool", "path"].every((name) => value[name] === undefined || typeof value[name] === "string");
}

function lineOf(step: Step): Line {
  return {
    ...(step.t === undefined ? {} : { t: step.t }),
    kind: step.kind,
    ...(step.text === undefined ? {} : { text: step.text }),
    ...(step.tool === undefined ? {} : { tool: step.tool }),
    ...(step.args === undefined ? {} : { args: step.args }),
    ...(step.path === undefined ? {} : { path: step.path }),
  };
}

function cleanEvents(events: readonly Step[], ctx: Context): Line[] {
  const counts: Counts = {};
  const repo = ctx.repoRoot.replace(/\/+$/, "");
  const cleanString = makeStringCleaner(ctx, counts);
  const out: Line[] = [];
  for (const original of events) {
    const e = lineOf(original);
    const outside = original.redactOutside === true || hasOutsidePath([e.text, e.args, e.path].filter((x) => x !== undefined), repo, ctx.homeDir) || (typeof e.path === "string" && isOutside(e.path, repo, ctx.homeDir));
    if (outside) {
      bump(counts, "OUTSIDE_REPO");
      if (e.text !== undefined) e.text = outsideRepo;
      if (e.args !== undefined) e.args = outsideRepo;
      if (e.path !== undefined) e.path = outsideRepo;
      out.push(e);
      continue;
    }
    const readPath = e.kind === "tool_result" && typeof e.path === "string" ? e.path : null;
    const stripSource = e.kind === "tool_result" && (original.redactSource === true || (readPath !== null && !keepsSource(readPath, ctx)));
    const isContentTool = e.kind === "tool_call" && typeof e.tool === "string" && contentTool.test(e.tool);
    if (e.text !== undefined) e.text = cleanString(e.text);
    if (e.args !== undefined) {
      const args = original.redactArgs === true ? redactArgValues(e.args, counts) : isContentTool ? dropContent(e.args, ctx, counts) : e.args;
      e.args = mapStrings(args, (s) => (s === sourceMarker ? s : cleanString(s)));
    }
    if (e.path !== undefined) e.path = cleanString(e.path);
    if (stripSource) {
      e.text = sourceMarker;
      bump(counts, "SOURCE");
    }
    out.push(e);
  }
  return out;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const headBytes = 32 * 1024;
const tailBytes = 8 * 1024;

const lengthOf = (line: string): number => encoder.encode(line).length;

function headSlice(buf: Uint8Array, limit: number): Uint8Array {
  let end = Math.min(limit, buf.length);
  while (end > 0 && ((buf[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return buf.subarray(0, end);
}

function tailSlice(buf: Uint8Array, limit: number): Uint8Array {
  let start = Math.max(0, buf.length - limit);
  while (start < buf.length && ((buf[start] ?? 0) & 0xc0) === 0x80) start += 1;
  return buf.subarray(start);
}

function clipText(text: string, head: number, tail: number): string | null {
  const buf = encoder.encode(text);
  if (buf.length <= head + tail) return null;
  const front = headSlice(buf, head);
  const back = tailSlice(buf, tail);
  const omitted = buf.length - front.length - back.length;
  if (omitted <= 0) return null;
  return `${decoder.decode(front)}\n[TRUNCATED:${omitted}]\n${decoder.decode(back)}`;
}

function shorten(line: string, allKinds = false): string | null {
  const e = parsedJson(line)?.value;
  if (!isRecord(e)) return null;
  if (typeof e.text === "string" && (allKinds || e.kind === "tool_result")) {
    const clipped = clipText(e.text, headBytes, tailBytes);
    if (clipped !== null) return JSON.stringify({ ...e, text: clipped });
  }
  if (allKinds && e.kind === "tool_call" && e.args !== undefined && lengthOf(JSON.stringify(e.args)) > headBytes + tailBytes) {
    return JSON.stringify({ ...e, args: "[TRUNCATED]" });
  }
  return null;
}

function truncateToLimit(lines: readonly string[], limit: number): string[] | null {
  let total = lines.reduce((sum, line) => sum + lengthOf(line) + 1, 0);
  const out = [...lines];
  if (total <= limit) return out;
  for (const allKinds of [false, true]) {
    const order = out.map((line, index) => [lengthOf(line), index] as const).sort((a, b) => b[0] - a[0]);
    for (const [, index] of order) {
      const next = shorten(out[index] ?? "", allKinds);
      if (next === null) continue;
      total += lengthOf(next) - lengthOf(out[index] ?? "");
      out[index] = next;
      if (total <= limit) return out;
    }
  }
  while (total > limit && out.length > 2) {
    const mid = Math.floor(out.length / 2);
    total -= lengthOf(out[mid] ?? "") + 1;
    out.splice(mid, 1);
  }
  return total <= limit ? out : null;
}

const readTool = /^(?:read|notebookread|view|readfile|read_file|cat)$/i;
const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const toolName = /^[A-Za-z0-9_.:-]{1,64}$/;

function isoTime(t: unknown): string | undefined {
  return typeof t === "string" && isoPattern.test(t) && !Number.isNaN(Date.parse(t)) ? t : undefined;
}

function parsedJson(text: string): { readonly value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

function parseLines(lines: readonly string[]): (Record<string, unknown> | null)[] {
  return lines.map((line) => {
    const o = parsedJson(line)?.value;
    return isRecord(o) ? o : null;
  });
}

function commandText(args: unknown): string {
  if (!isRecord(args)) return "";
  const c = args.command ?? args.cmd;
  if (Array.isArray(c)) {
    if (c.length === 3 && c.every((x) => typeof x === "string") && /^(?:ba|z|da|k)?sh$/.test(String(c[0])) && /^-[a-z]*c$/.test(String(c[1]))) return String(c[2]);
    return c.filter((x): x is string => typeof x === "string").join(" ");
  }
  return typeof c === "string" ? c : "";
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((b): b is { text: string } => isRecord(b) && b.type === "text" && typeof b.text === "string").map((b) => b.text).join("\n");
}

function readPathFor(input: unknown): string | undefined {
  if (!isRecord(input)) return undefined;
  for (const k of pathKeys) {
    const found = input[k];
    if (typeof found === "string") return found;
  }
  return undefined;
}

function readPathOf(name: unknown, input: unknown): string | undefined {
  return typeof name === "string" && readTool.test(name) ? readPathFor(input) : undefined;
}

function stepsOf(items: readonly Item[]): Step[] {
  const calls = new Map<string, Call>();
  const events: Step[] = [];
  for (const it of items) {
    if (it.kind === "tool_call" && typeof it.callId === "string") calls.set(it.callId, { name: it.tool, input: it.args });
    const e: Step = { kind: it.kind };
    const t = isoTime(it.t);
    if (t !== undefined) e.t = t;
    if (it.text !== undefined) e.text = it.text;
    if (it.kind === "tool_call") {
      if (typeof it.tool !== "string" || !toolName.test(it.tool)) continue;
      e.tool = it.tool;
      e.args = it.args;
    } else if (it.kind === "tool_result") {
      if (it.failed) e.failed = true;
      const call = typeof it.callId === "string" ? calls.get(it.callId) : undefined;
      if (call && !(typeof call.name === "string" && toolName.test(call.name))) continue;
      if (call && typeof call.name === "string") {
        e.tool = call.name;
        e.call = call;
        const path = readPathOf(call.name, call.input);
        if (path !== undefined) e.path = path;
      }
    }
    if (it.cwd !== undefined) e.cwd = it.cwd;
    events.push(e);
  }
  return events;
}

function readClaudeCode(lines: readonly string[], sidechain = false): Step[] {
  const items: Item[] = [];
  for (const r of parseLines(lines)) {
    if (!r || (r.isSidechain === true && !sidechain)) continue;
    if (r.type !== "user" && r.type !== "assistant") continue;
    const content = isRecord(r.message) ? r.message.content : undefined;
    const t = r.timestamp;
    const cwd = typeof r.cwd === "string" ? r.cwd : undefined;
    if (typeof content === "string") {
      if (r.type === "user" && r.isMeta !== true) items.push({ kind: "user", t, cwd, text: content });
      continue;
    }
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (!isRecord(b)) continue;
      if (b.type === "text" && typeof b.text === "string") {
        if (r.isMeta !== true) items.push({ kind: r.type, t, cwd, text: b.text });
      } else if (b.type === "tool_use" && r.type === "assistant") {
        items.push({ kind: "tool_call", t, cwd, tool: b.name, args: b.input, callId: b.id });
      } else if (b.type === "tool_result" && r.type === "user") {
        items.push({ kind: "tool_result", t, cwd, text: resultText(b.content), callId: b.tool_use_id, failed: b.is_error === true });
      }
    }
  }
  return stepsOf(items);
}

const codexHarnessText = /^\s*(?:<environment_context>|<user_instructions>|# AGENTS\.md)/;

function codexText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((b): b is { text: string } => isRecord(b) && (b.type === "input_text" || b.type === "output_text") && typeof b.text === "string").map((b) => b.text).join("\n");
}

function codexArgs(raw: unknown): unknown {
  if (typeof raw !== "string") return raw !== null && typeof raw === "object" ? raw : {};
  const v = parsedJson(raw)?.value;
  return isRecord(v) ? v : { input: raw };
}

function readCodex(lines: readonly string[]): Step[] {
  const items: Item[] = [];
  let cwd: string | undefined;
  for (const r of parseLines(lines)) {
    if (!r) continue;
    const p = r.payload;
    if (!isRecord(p)) continue;
    if (r.type === "session_meta" || r.type === "turn_context") {
      if (typeof p.cwd === "string") cwd = p.cwd;
      continue;
    }
    if (r.type !== "response_item") continue;
    const t = r.timestamp;
    if (p.type === "message") {
      if (p.role !== "user" && p.role !== "assistant") continue;
      const text = codexText(p.content);
      if (p.role === "user" && codexHarnessText.test(text)) continue;
      items.push({ kind: p.role, t, cwd, text });
    } else if (p.type === "function_call" || p.type === "custom_tool_call") {
      items.push({ kind: "tool_call", t, cwd, tool: p.name, args: codexArgs(p.type === "function_call" ? p.arguments : p.input), callId: p.call_id });
    } else if (p.type === "function_call_output" || p.type === "custom_tool_call_output") {
      const out = p.output;
      const text = typeof out === "string" ? out : Array.isArray(out) ? out.filter((b): b is { text: string } => isRecord(b) && typeof b.text === "string").map((b) => b.text).join("\n") : "";
      items.push({ kind: "tool_result", t, cwd, text, callId: p.call_id });
    }
  }
  return stepsOf(items);
}

const agentKinds = new Set<string>(["user", "assistant", "tool_call", "tool_result"]);
const isKind = (value: unknown): value is Kind => typeof value === "string" && agentKinds.has(value);

function readAgentLog(lines: readonly string[]): Step[] {
  const events: Step[] = [];
  const calls = new Map<string, Call>();
  for (const r of parseLines(lines)) {
    if (!r || !isKind(r.kind)) continue;
    const e: Step = { kind: r.kind };
    const t = isoTime(r.t);
    if (t !== undefined) e.t = t;
    if (typeof r.text === "string") e.text = r.text;
    if (r.kind === "tool_call") {
      if (typeof r.tool !== "string" || !toolName.test(r.tool)) continue;
      e.tool = r.tool;
      if (r.args !== undefined) e.args = r.args;
      if (typeof r.callId === "string") calls.set(r.callId, { name: r.tool, input: r.args });
    } else if (r.kind === "tool_result") {
      if (typeof r.tool === "string" && toolName.test(r.tool)) e.tool = r.tool;
      const call = typeof r.callId === "string" ? calls.get(r.callId) : undefined;
      if (call && call.name === e.tool) e.call = call;
      if (r.failed === true) e.failed = true;
      e.text ??= "";
    } else if (e.text === undefined) continue;
    events.push(e);
  }
  return events;
}

function streamLog(lines: readonly string[]): string[] {
  const out: Record<string, unknown>[] = [];
  const tools = new Map<string, string>();
  for (const r of parseLines(lines)) {
    if (!r) continue;
    const t = r.timestamp;
    const last = out.at(-1);
    if (r.type === "message" && (r.role === "user" || r.role === "assistant") && typeof r.content === "string") {
      if (r.delta === true && last?.kind === r.role && last.delta === true) last.text = `${String(last.text)}${r.content}`;
      else out.push({ t, kind: r.role, text: r.content, delta: r.delta === true });
    } else if (r.type === "text" && typeof r.text === "string") {
      out.push({ t, kind: "assistant", text: r.text });
    } else if (r.type === "tool_use" && typeof r.tool_name === "string") {
      if (typeof r.tool_id === "string") tools.set(r.tool_id, r.tool_name);
      out.push({ t, kind: "tool_call", tool: r.tool_name, args: r.parameters, callId: r.tool_id });
    } else if (r.type === "tool_result") {
      out.push({ t, kind: "tool_result", tool: typeof r.tool_id === "string" ? tools.get(r.tool_id) : undefined, text: typeof r.output === "string" ? r.output : "", callId: r.tool_id, failed: r.is_error === true || r.status === "error" });
    } else if (r.event === "step_update" && isRecord(r.step_update)) {
      const step = r.step_update;
      const stepType = step.step_type;
      if (stepType === "agent_response" && typeof step.text_delta === "string") {
        if (last?.kind === "assistant" && last.delta === true) last.text = `${String(last.text)}${step.text_delta}`;
        else out.push({ t, kind: "assistant", text: step.text_delta, delta: true });
      } else if (stepType === "tool" && typeof step.tool_name === "string") {
        const info = isRecord(step.tool_info) ? step.tool_info : undefined;
        const callId = String(out.length);
        out.push({ t, kind: "tool_call", tool: step.tool_name, args: info?.arguments ?? info?.input ?? info, callId });
        if (typeof info?.output === "string" || typeof info?.result === "string") {
          out.push({ t, kind: "tool_result", tool: step.tool_name, text: typeof info.output === "string" ? info.output : String(info.result), callId, failed: step.state === "FAILED" || info.is_error === true });
        }
      }
    } else if (r.type === "item.completed" && isRecord(r.item)) {
      const item = r.item;
      if (item.type === "agent_message" && typeof item.text === "string") out.push({ t, kind: "assistant", text: item.text });
      else if (item.type === "command_execution" && typeof item.command === "string") {
        const callId = String(out.length);
        out.push({ t, kind: "tool_call", tool: "shell", args: { command: item.command }, callId });
        out.push({ t, kind: "tool_result", tool: "shell", text: typeof item.aggregated_output === "string" ? item.aggregated_output : "", callId, failed: item.status === "failed" || (typeof item.exit_code === "number" && item.exit_code !== 0) });
      } else if (item.type === "file_change") out.push({ t, kind: "tool_call", tool: "apply_patch", args: { changes: item.changes } });
      else if (item.type === "mcp_tool_call" && typeof item.tool === "string") out.push({ t, kind: "tool_call", tool: item.tool, args: item.arguments });
    }
  }
  return out.map(({ delta: _delta, ...line }) => JSON.stringify(line));
}

function writtenPaths(events: readonly Step[]): string[] {
  const out: string[] = [];
  for (const e of events) {
    if (e.kind !== "tool_call" || typeof e.tool !== "string" || !contentTool.test(e.tool) || !isRecord(e.args)) continue;
    for (const k of pathKeys) {
      const found = e.args[k];
      if (typeof found === "string") out.push(found);
    }
  }
  return out;
}

export function writtenIn(session: Session, root: string, homeDir: string): string[] {
  const aliased = aliasedSteps(session.steps, root);
  return [...new Set(writtenPaths(aliased).map((p) => normalise(p, checkoutAlias, homeDir)).filter((abs) => insideRepo(abs, checkoutAlias)).map((abs) => `${root}${abs.slice(checkoutAlias.length)}`))];
}

type Status = "none" | "file" | "dir" | "unknown";

interface Index {
  readonly root: string;
  readonly written: Set<string>;
  readonly hasFilesUnder: (dir: string) => boolean;
  readonly isRepoFile: (abs: string) => boolean;
  readonly status: (abs: string) => Status;
  readonly names: (dir: string) => string[] | null;
}

function makeRepoIndex(events: readonly Step[], checkout: Checkout, homeDir: string): Index {
  const root = checkoutAlias;
  const at = (rel: string): string => `${root}/${rel.replace(/\/+$/, "")}`;
  const tracked = new Set((checkout.tracked ?? []).filter(Boolean).map(at));
  const written = new Set<string>();
  for (const p of writtenPaths(events)) {
    const abs = normalise(p, root, homeDir);
    if (insideRepo(abs, root)) written.add(abs);
  }
  const ignoredList = (checkout.ignored ?? []).filter(Boolean).map(at);
  const ignoredSet = new Set(ignoredList);
  const ignored = new Set<string>();
  for (const abs of written) {
    if (tracked.has(abs)) continue;
    if (checkout.ignored === null || ignoredSet.has(abs) || ignoredList.some((dir) => abs.startsWith(`${dir}/`))) ignored.add(abs);
  }
  const files = new Set([...tracked, ...(checkout.others ?? []).filter(Boolean).map(at)]);
  const dirs = new Set<string>([root]);
  for (const file of files) {
    const parts = file.split("/");
    for (let i = 2; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  const opaque = [`${root}/.git`];
  const kept = (): string[] => [...tracked, ...written].filter((a) => !ignored.has(a));
  const listed = checkout.tracked !== null && checkout.others !== null;
  const status = (abs: string): Status => {
    if (!insideRepo(abs, root) || !listed || opaque.some((dir) => abs === dir || abs.startsWith(`${dir}/`))) return "unknown";
    return files.has(abs) ? "file" : dirs.has(abs) ? "dir" : "none";
  };
  return {
    root,
    written,
    hasFilesUnder: (dir) => {
      const prefix = `${dir.replace(/\/+$/, "")}/`;
      return kept().some((a) => a.startsWith(prefix));
    },
    isRepoFile: (abs) => insideRepo(abs, root) && (tracked.has(abs) || written.has(abs)) && !ignored.has(abs),
    status,
    names: (dir) => {
      if (status(dir) !== "dir") return status(dir) === "none" ? [] : null;
      const prefix = `${dir === "/" ? "" : dir}/`;
      const found = new Set<string>();
      for (const each of [...files, ...dirs]) if (each.startsWith(prefix) && each.length > prefix.length) found.add(each.slice(prefix.length).split("/")[0] ?? "");
      return [...found];
    },
  };
}

const skipDirs = new Set([".git", "node_modules", "dist", "build", "target", ".venv", "venv", "vendor", "__pycache__", ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", "coverage", "out", ".gradle", ".tox", ".pytest_cache", ".mypy_cache", ".parcel-cache", ".vercel", ".output"]);
const maxGuardFiles = 5000;
const maxGuardStrings = 50000;
export const maxGuardFileBytes = 64 * 1024;
export const maxGuardTotalBytes = 32 * 1024 * 1024;

const secretSplit = /[\s"'`,;{}()[\]=:#@/]+/;
const urlUserinfo = /(?<![A-Za-z0-9+.-])[A-Za-z][A-Za-z0-9+.-]*:\/\/(?!@)([^\s/@:]*)(?::([^\s/@]*))?@/g;
const hostName = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

function addGuardString(into: Set<string>, v: string | undefined): void {
  if (v && v.length >= 8 && !hostName.test(v)) into.add(v);
}

const cleanValue = (v: string): string => v.trim().replace(/^["']+/, "").replace(/["',;]+$/, "");

function addSecretStrings(text: string, into: Set<string>): void {
  for (const line of text.split(/\r?\n/)) {
    addGuardString(into, line.trim());
    addGuardString(into, cleanValue(line));
    for (const sep of ["=", ":"]) {
      const i = line.indexOf(sep);
      if (i < 0) continue;
      addGuardString(into, cleanValue(line.slice(i + 1)));
    }
    for (const m of line.matchAll(urlUserinfo)) for (const part of [m[1], m[2]]) addGuardString(into, part);
    for (const piece of line.split(secretSplit)) if (/[\p{L}\p{N}]/u.test(piece)) addGuardString(into, piece);
  }
}

const credentialKeys = new Set(["oauth_token", "token", "authtoken", "password", "secret", "auth", "aws_access_key_id", "aws_secret_access_key", "aws_session_token", "identitytoken", "registrytoken", "access_token", "refresh_token", "id_token", "openai_api_key", "client_key_data"].map((k) => k.replace(/[_-]+/g, "")));

function credentialKey(raw: string): string {
  return (raw.trim().replace(/^["']+|["']+$/g, "").replace(/[_-]+/g, "").split(/[:/]/).pop() ?? "").toLowerCase();
}

function addCredentialValues(file: string, text: string, into: Set<string>): void {
  if (file === ".netrc") {
    const words = text.split(/\s+/);
    for (let i = 0; i < words.length - 1; i++) if (/^(?:login|password|account)$/.test(words[i] ?? "")) addGuardString(into, words[i + 1]);
    return;
  }
  const json = file.endsWith(".json") ? parsedJson(text) : undefined;
  if (json !== undefined) {
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) for (const x of v) walk(x);
      else if (isRecord(v))
        for (const [k, x] of Object.entries(v)) {
          if (typeof x === "string" && credentialKeys.has(credentialKey(k))) addGuardString(into, x);
          else walk(x);
        }
    };
    walk(json.value);
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    if (file === ".git-credentials" || file === ".config/git/credentials") {
      for (const m of line.matchAll(urlUserinfo)) for (const part of [m[1], m[2]]) addGuardString(into, part);
      continue;
    }
    const t = line.trim();
    if (t === "" || t.startsWith("#") || t.startsWith(";")) continue;
    const eq = t.indexOf("=");
    const colon = t.indexOf(":");
    const i = file === ".npmrc" || colon < 0 ? eq : eq < 0 ? colon : Math.min(eq, colon);
    if (i <= 0) continue;
    if (!credentialKeys.has(credentialKey(t.slice(0, i)))) continue;
    addGuardString(into, cleanValue(t.slice(i + 1)));
  }
}

interface GuardPlan {
  readonly paths: readonly string[];
  readonly capped: boolean;
}

export function guardPlan(checkout: Checkout, written: readonly string[]): GuardPlan {
  if (checkout.others === null) return { paths: [], capped: true };
  const writtenSet = new Set(written);
  const ignoredList = (checkout.ignored ?? []).filter(Boolean).map((rel) => `${checkout.root}/${rel.replace(/\/+$/, "")}`);
  const ignored = (abs: string): boolean => checkout.ignored === null || ignoredList.some((each) => abs === each || abs.startsWith(`${each}/`));
  const paths: string[] = [];
  for (const rel of checkout.others) {
    if (!rel) continue;
    if (rel.split("/").slice(0, -1).some((seg) => skipDirs.has(seg))) continue;
    const abs = `${checkout.root}/${rel}`;
    if (writtenSet.has(abs) && !ignored(abs)) continue;
    if (paths.length >= maxGuardFiles) return { paths, capped: true };
    paths.push(abs);
  }
  return { paths, capped: false };
}

export function knownSecrets(credentials: readonly (readonly [file: string, text: string])[], files: readonly string[], capped: boolean, extra: readonly string[]): Known {
  const found = new Set<string>();
  for (const [file, text] of credentials) addCredentialValues(file, text, found);
  for (const value of extra) addGuardString(found, value);
  let over = capped;
  for (const text of files) {
    addSecretStrings(text, found);
    if (found.size > maxGuardStrings) {
      over = true;
      break;
    }
  }
  const list = [...found];
  return { strings: list.slice(0, maxGuardStrings), capped: over || list.length > maxGuardStrings };
}

const writeTool = /^(?:write|edit|multiedit|notebookedit|apply_patch)$/i;
const searchTool = /^(?:grep|glob|search|find)$/i;
const shellTool = /^(?:bash|shell|sh|zsh|exec_command|local_shell|container\.exec|shell_command|run_shell_command|run_terminal_cmd)$/i;

function analysedTool(tool: string): boolean {
  return shellTool.test(tool) || readTool.test(tool) || writeTool.test(tool) || searchTool.test(tool);
}

function exactConfirmation(text: string, call: Call | undefined): boolean {
  const p = readPathFor(call?.input);
  if (p === undefined || p === "") return false;
  const t = text.trim();
  return [`File created successfully at: ${p}`, `File updated successfully at: ${p}`, `The file ${p} has been updated successfully.`, `The file ${p} has been created successfully.`, `The file ${p} has been updated.`, `Successfully wrote to ${p}`].includes(t);
}

const interpreter = /^(?:python[\d.]*|pypy[\d.]*|node|nodejs|deno|bun|perl|ruby|php|lua|luajit|Rscript|R)$/;
const unquote = (t: string): string => t.replace(/^["'`]+|["'`]+$/g, "");
const dirChanges = [/(?:^|[\s;&|(])(?:cd|pushd)\s+(\S+)/g, /\bgit\s+-C\s+(\S+)/g, /(?:^|\s)-C\s+(\S+)/g, /--(?:cwd|directory|workdir|work-tree|prefix)(?:=|\s+)(\S+)/g];

interface Guard {
  readonly repoRoot: string;
  readonly homeDir: string;
  readonly keepRepoFiles: boolean;
  readonly isRepoFile: (abs: string) => boolean;
  readonly hasFilesUnder: (dir: string) => boolean;
  readonly status: (abs: string) => Status;
  readonly names: (dir: string) => string[] | null;
  readonly capped: boolean;
}

function dirTargets(call: Call | undefined): string[] {
  const cmd = commandText(call?.input);
  const targets: string[] = [];
  for (const re of dirChanges) for (const m of cmd.matchAll(re)) targets.push(unquote(m[1] ?? ""));
  return targets;
}

function leavesRepo(call: Call | undefined, g: Guard, base: string): boolean {
  const input = call?.input;
  const cmd = commandText(input);
  const targets = dirTargets(call);
  if (/(?:^|[;&|(]\s*)(?:cd|pushd)\s*(?:$|[;&|)])/.test(cmd)) return true;
  if (isRecord(input) && typeof input.workdir === "string") targets.push(input.workdir);
  return targets.some((t) => t === "-" || /[$`]/.test(t) || isOutside(t, base, g.homeDir));
}

const shellName = /^(?:ba|z|da|k|c|tc|fi)?sh$/;

function unresolvable(call: Call | undefined, cwd: string | undefined, g: Guard): boolean {
  const input = call?.input;
  const cmd = commandText(input);
  if (dirTargets(call).length > 0) return true;
  if (/(?:^|[\s;&|(])(?:cd|pushd|popd)\b/.test(cmd)) return true;
  if (isRecord(input) && typeof input.workdir === "string") {
    const same = cwd !== undefined && normalise(input.workdir, cwd, g.homeDir) === normalise(cwd, cwd, g.homeDir);
    if (!same) return true;
  }
  if (/[{}\\]/.test(cmd)) return true;
  if (/\$\(|`|\$[A-Za-z_{'"]/.test(cmd)) return true;
  if (/(?:^|[\s;&|(])(?:xargs|eval|source)\b/.test(cmd)) return true;
  if (/(?:^|[;&|(]\s*)\.\s/.test(cmd) || /^\s*\.\s/.test(cmd)) return true;
  if (/\bfind\b/.test(cmd) && /\s-(?:exec|execdir|ok|okdir)\b/.test(cmd)) return true;
  if (/\b(?:setopt|unsetopt|shopt|emulate|GLOBIGNORE)\b/.test(cmd)) return true;
  if (/(?:^|[\s;&|(])set\s+[-+]o\b/.test(cmd)) return true;
  if (gitRefused(cmd)) return true;
  if (/(?:^|[\s;&|(])(?:rg|ag|ack|tar)\b/.test(cmd)) return true;
  const words = cmd.split(/\s+/).filter(Boolean);
  if (/(?:^|[\s;&|(])(?:e?grep|fgrep|cp|zip|unzip|rsync|scp|7z)\b/.test(cmd) && words.some((w) => /^-[A-Za-z]*[rR][A-Za-z]*$/.test(w) || w === "--recursive")) return true;
  for (let i = 0; i < words.length; i++) {
    const tool = (words[i] ?? "").split("/").pop() ?? "";
    if (!interpreter.test(tool)) continue;
    for (let j = i + 1; j < words.length && (words[j] ?? "").startsWith("-"); j++) {
      const f = words[j] ?? "";
      if (/^--(?:eval|print|exec|command)$/.test(f)) return true;
      if (/^-[A-Za-z]*[cepEn][A-Za-z]*$/.test(f)) return true;
      if (tool === "php" && /^-[A-Za-z]*r[A-Za-z]*$/.test(f)) return true;
    }
  }
  for (let i = 0; i < words.length; i++) {
    if (!shellName.test(unquote(words[i] ?? "").split("/").pop() ?? "")) continue;
    for (let j = i + 1; j < words.length && !/^(?:;|&&|\|\||\|)$/.test(words[j] ?? ""); j++) {
      const f = words[j] ?? "";
      if (/^-[A-Za-z]*c[A-Za-z]*$/.test(f) || f === "--command") return true;
      if (/^[-+][oO]$/.test(f) || /^[-+]O\S/.test(f)) return true;
    }
  }
  for (const word of words) {
    if (/[()^]/.test(word)) return true;
    if (word.indexOf("~") > 0 || word.indexOf("#") > 0) return true;
    if (word.length > 1 && /["']/.test(word.slice(1, -1))) return true;
    if (word.includes(":") && !word.includes("://") && !/:$/.test(word)) return true;
  }
  return false;
}

type Verdict = "ok" | "dir" | "source" | "outside";

function fileStatus(abs: string, g: Guard): Verdict {
  const st = g.status(abs);
  if (st === "none") return "ok";
  if (st === "unknown") return insideRepo(abs, g.repoRoot) ? "source" : "outside";
  if (st === "dir") return "dir";
  return g.isRepoFile(abs) ? "ok" : "source";
}

const globChars = /[*?[\]]/;
const maxGlobMatches = 500;

function segmentRegExp(seg: string): RegExp | null {
  let re = "";
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i] ?? "";
    if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "[") {
      const end = seg.indexOf("]", i + 2);
      if (end < 0) {
        re += "\\[";
        continue;
      }
      let body = seg.slice(i + 1, end);
      if (body.startsWith("!")) body = `^${body.slice(1)}`;
      re += `[${body}]`;
      i = end;
    } else re += c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  try {
    return new RegExp(`^${re}$`);
  } catch {
    return null;
  }
}

const joined = (dir: string, name: string): string => resolved(`${dir}/${name}`);

function expandGlob(word: string, base: string, g: Guard): string[] | null {
  const p = expandTilde(word, g.homeDir);
  let dirs = [p.startsWith("/") ? "/" : base];
  for (const seg of p.split("/").filter(Boolean)) {
    const next: string[] = [];
    for (const dir of dirs) {
      if (!globChars.test(seg)) {
        next.push(joined(dir, seg));
        continue;
      }
      const re = segmentRegExp(seg);
      if (re === null) return null;
      const listed = g.names(dir);
      if (listed === null) return null;
      const names = seg.startsWith(".") ? [...listed, ".", ".."] : listed;
      for (const n of names) if (re.test(n)) next.push(joined(dir, n));
      if (next.length > maxGlobMatches) return null;
    }
    dirs = next;
  }
  return dirs.filter((d) => g.status(d) !== "none");
}

function globTouches(word: string, g: Guard, base: string): Verdict {
  if (word.includes("**")) return "source";
  const matches = expandGlob(word, base, g);
  if (matches === null || matches.length === 0) return "source";
  let verdict: Verdict = "ok";
  for (const m of matches) {
    const abs = resolved(m.startsWith("/") ? m : `${base}/${m}`);
    if (!insideRepo(abs, g.repoRoot)) return "outside";
    const st = fileStatus(abs, g);
    if (st === "outside") return "outside";
    if (st !== "ok" || g.status(abs) !== "file") verdict = "source";
  }
  return verdict;
}

function commandTouches(cmd: string, g: Guard, base: string): Verdict {
  let verdict: Verdict = "ok";
  const raws = cmd.split(/[\s;&|<>()"'`=,]+/).filter(Boolean);
  if (raws.length > 400) return "source";
  const quoted = [...cmd.matchAll(/"([^"]+)"|'([^']+)'/g)].map((match) => match[1] ?? match[2] ?? "");
  for (const raw of [...raws, ...quoted]) {
    if (!raw || raw.startsWith("-")) continue;
    if (safeAbsolute.has(raw)) continue;
    if (globChars.test(raw)) {
      const st = globTouches(raw, g, base);
      if (st === "outside") return "outside";
      if (st === "source") verdict = "source";
      continue;
    }
    const abs = normalise(raw, base, g.homeDir);
    if ((raw.includes("/") || raw.startsWith("~")) && !insideRepo(abs, g.repoRoot)) return "outside";
    const st = fileStatus(abs, g);
    if (st === "outside") return "outside";
    if (st === "source" || st === "dir") verdict = "source";
  }
  return verdict;
}

const gitAllowed: Readonly<Record<string, RegExp>> = {
  status: /^(?:-s|--short|--porcelain(?:=v[12])?|-b|--branch|-sb|-bs|-u(?:no|normal|all)?|--untracked-files(?:=(?:no|normal|all))?|-z)$/,
  log: /^(?:--oneline|--(?:format|pretty)=.*|-n|-n\d+|-\d+|--max-count=\d+|--(?:since|until|after|before|author|grep)=.+|--stat|--shortstat|--name-only|--name-status|--graph|--decorate(?:=\w+)?|--all|--reverse|--no-merges|--first-parent)$/,
  diff: /^(?:--stat(?:=[\d,]+)?|--numstat|--shortstat|--name-only|--name-status|--cached|--staged)$/,
  branch: /^(?:-a|-r|-v|-vv|--list|--show-current|--all|--remotes)$/,
};
const gitContentRefused = /^(?:--check|--output(?:=.*)?)$/;

function gitCalls(cmd: string): { sub: string | undefined; args: string[]; all: string[] }[] {
  const calls: { sub: string | undefined; args: string[]; all: string[] }[] = [];
  for (const stage of cmd.split(/&&|\|\||;|\||\n/)) {
    const words = stage.trim().split(/\s+/).filter(Boolean).map(unquote);
    let i = 0;
    while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i] ?? "")) i++;
    if (words[i]?.split("/").pop() !== "git") continue;
    i++;
    while (i < words.length && (words[i] ?? "").startsWith("-")) {
      if (words[i] === "-c") i++;
      i++;
    }
    calls.push({ sub: words[i], args: words.slice(i + 1), all: words });
  }
  return calls;
}

function gitRefused(cmd: string): boolean {
  for (const { sub, args, all } of gitCalls(cmd)) {
    if (all.includes("--no-index")) return true;
    const allowed = sub === undefined ? undefined : gitAllowed[sub];
    if (allowed) {
      for (let i = 0; i < args.length; i++) {
        const a = args[i] ?? "";
        if (a === "--") break;
        if (!a.startsWith("-")) continue;
        if (!allowed.test(a)) return true;
        if (a === "-n" && !/^\d+$/.test(args[++i] ?? "")) return true;
      }
    } else if (args.some((a) => gitContentRefused.test(a))) return true;
  }
  return false;
}

const diffNames = /^--(?:stat(?:=\S*)?|numstat|shortstat|name-only|name-status)$/;
const findBlocked = /^-(?:exec|execdir|ok|okdir|delete|fprint|fprint0|fprintf|fls|printf|files0-from)$/;
const treeBlocked = /^--fromfile/;
const findPattern = /^-(?:name|iname|path|ipath|wholename|iwholename|regex|iregex|lname|ilname)$/;
const pipeFilter = /^(?:head|tail|wc|sort|uniq)$/;

function dirOk(abs: string, g: Guard): boolean {
  if (!insideRepo(abs, g.repoRoot)) return false;
  return abs === g.repoRoot || g.hasFilesUnder(abs);
}

function namedPathOk(word: string, g: Guard, base: string): boolean {
  if (/^[~$]/.test(word)) return false;
  if (globChars.test(word)) return globTouches(word, g, base) === "ok";
  const abs = normalise(word, base, g.homeDir);
  if (!insideRepo(abs, g.repoRoot)) return false;
  const st = g.status(abs);
  if (st === "none") return true;
  if (st === "dir") return dirOk(abs, g);
  return fileStatus(abs, g) === "ok";
}

function nameOnlyStage(words: readonly string[], g: Guard, base: string): boolean {
  const tool = words[0];
  let args = words.slice(1);
  const paths: string[] = [];
  if (tool === "git") {
    if (args[0] === "--no-pager") args = args.slice(1);
    const sub = args.shift();
    if (sub === undefined || !gitAllowed[sub]) return false;
    if (sub === "diff" && !args.some((a) => diffNames.test(a))) return false;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-n") i++;
      else if (!(args[i] ?? "").startsWith("-")) paths.push(args[i] ?? "");
    }
  } else if (tool === "ls" || tool === "tree") {
    if (tool === "tree" && args.some((a) => treeBlocked.test(a))) return false;
    for (const a of args) if (!a.startsWith("-")) paths.push(a);
  } else if (tool === "find") {
    for (let i = 0; i < args.length; i++) {
      const a = args[i] ?? "";
      if (findBlocked.test(a)) return false;
      if (findPattern.test(a)) i++;
      else if (!a.startsWith("-") && a !== "!" && a !== "(" && a !== ")") paths.push(a);
    }
  } else return false;
  return paths.every((p) => namedPathOk(p, g, base));
}

function nameOnlyCommand(cmd: string, g: Guard, base: string): boolean {
  if (!dirOk(base, g)) return false;
  const c = cmd.replace(/\s[12]?>&[12](?=\s|$)/g, " ").replace(/\s2>\s*\/dev\/null(?=\s|$)/g, " ");
  if (/[<>()\n\r]|(?<!&)&(?!&)/.test(c)) return false;
  for (const statement of c.split(/&&|\|\||;/)) {
    const stages = statement.split("|");
    for (let i = 0; i < stages.length; i++) {
      const words = (stages[i] ?? "").trim().split(/\s+/).filter(Boolean).map(unquote);
      if (words.length === 0) return false;
      if (i === 0) {
        if (!nameOnlyStage(words, g, base)) return false;
      } else if (!pipeFilter.test(words[0] ?? "") || !words.slice(1).every((w) => /^(?:-[A-Za-z]+\d*|-?\d+)$/.test(w))) return false;
    }
  }
  return true;
}

function outputTouches(text: string, g: Guard, base: string): Verdict {
  let verdict: Verdict = "ok";
  for (const line of text.split("\n").slice(0, 2000)) {
    const l = line.trim();
    if (!l || l.length > 400) continue;
    const cands: string[] = [];
    if (!/\s/.test(l)) cands.push(l);
    const colon = l.indexOf(":");
    if (colon > 0) cands.push(l.slice(0, colon));
    for (const c of cands) {
      if (!/[./]/.test(c) || /\s/.test(c)) continue;
      const st = fileStatus(normalise(c, base, g.homeDir), g);
      if (st === "outside") return "outside";
      if (st === "source") verdict = "source";
    }
  }
  return verdict;
}

const patchLine = /^(?:@@ |diff --|--- |\+\+\+ |index [0-9a-f]+\.\.|Binary files |GIT binary patch|rename (?:from|to) |copy (?:from|to) |similarity index)/;

function headerPaths(line: string): string[] | null {
  if (line.startsWith("diff --git ")) {
    const rest = line.slice(11);
    const n = (rest.length - 5) / 2;
    if (Number.isInteger(n) && n > 0) {
      const p = rest.slice(2, 2 + n);
      if (rest === `a/${p} b/${p}`) return [p];
    }
    const m = /^a\/(.+) b\/(.+)$/.exec(rest);
    return m ? [m[1] ?? "", m[2] ?? ""] : null;
  }
  if (/^diff --(?:cc|combined) /.test(line)) return [line.replace(/^diff --(?:cc|combined) /, "")];
  const dash = /^(?:---|\+\+\+) (.*?)(?:\t.*)?$/.exec(line);
  if (dash) {
    if (dash[1] === "/dev/null") return [];
    const m = /^[ab]\/(.+)$/.exec(dash[1] ?? "");
    return m ? [m[1] ?? ""] : null;
  }
  const moved = /^(?:rename|copy) (?:from|to) (.+)$/.exec(line);
  if (moved) return [moved[1] ?? ""];
  return [];
}

function patchTouches(text: string, g: Guard): Verdict {
  let patch = false;
  let named = 0;
  for (const line of text.split("\n")) {
    if (!patchLine.test(line)) continue;
    patch = true;
    const paths = headerPaths(line);
    if (paths === null) return "source";
    for (const p of paths) {
      if (p.startsWith('"')) return "source";
      named++;
      const abs = normalise(p, g.repoRoot, g.homeDir);
      if (!insideRepo(abs, g.repoRoot)) return "outside";
      if (!g.isRepoFile(abs)) return "source";
    }
  }
  return patch && named === 0 ? "source" : "ok";
}

function analysedResult(e: Step, call: Call, g: Guard, base: string, tool: string): Verdict {
  const cmd = commandText(call.input);
  if (leavesRepo(call, g, base)) return "outside";
  if (e.path !== undefined) return "ok";
  if (contentTool.test(tool)) {
    const p = readPathFor(call.input);
    if (p === undefined) return "source";
    e.path = p;
    return "ok";
  }
  if (readTool.test(tool) || g.capped || unresolvable(call, e.cwd, g)) return "source";
  if (shellTool.test(tool) && nameOnlyCommand(cmd, g, base)) return outputTouches(e.text ?? "", g, base) === "outside" ? "outside" : "ok";
  let verdict = commandTouches(cmd, g, base);
  if (searchTool.test(tool)) {
    const p = readPathFor(call.input);
    if (p !== undefined) {
      const st = fileStatus(normalise(p, base, g.homeDir), g);
      if (st !== "ok") verdict = st === "dir" ? "source" : st;
    }
  }
  if (verdict !== "outside") verdict = outputTouches(e.text ?? "", g, base) === "ok" ? verdict : "source";
  if (verdict !== "outside" && gitCalls(cmd).length > 0) {
    const p = patchTouches(e.text ?? "", g);
    if (p !== "ok") verdict = p;
  }
  return verdict;
}

function resultVerdict(e: Step, g: Guard): Verdict {
  const tool = typeof e.tool === "string" ? e.tool : "";
  if (!g.keepRepoFiles) {
    const t = (e.text ?? "").trim();
    return t === "" || (writeTool.test(tool) && exactConfirmation(t, e.call)) ? "ok" : "source";
  }
  if (!e.call || !analysedTool(tool)) return "source";
  return analysedResult(e, e.call, g, e.cwd ?? g.repoRoot, tool);
}

function guardEvents(events: readonly Step[], g: Guard): Step[] {
  const out: Step[] = [];
  for (const e of events) {
    if (e.cwd !== undefined && isOutside(e.cwd, g.repoRoot, g.homeDir)) continue;
    if (e.kind === "tool_call" && !analysedTool(typeof e.tool === "string" ? e.tool : "")) e.redactArgs = true;
    if (e.kind === "tool_result") {
      const verdict = resultVerdict(e, g);
      if (verdict === "outside") e.redactOutside = true;
      else if (verdict === "source" || verdict === "dir") e.redactSource = true;
    }
    out.push(e);
  }
  return out;
}

const injectedOpen = /<(system-reminder|bash-stdout|bash-stderr|local-command-stdout|local-command-stderr)>/g;

function stripInjected(text: string): string {
  if (!text.includes("<")) return text;
  let out = "";
  let from = 0;
  const open = new RegExp(injectedOpen.source, "g");
  for (;;) {
    const m = open.exec(text);
    if (m === null) break;
    out += text.slice(from, m.index);
    const close = `</${m[1] ?? ""}>`;
    const end = text.indexOf(close, m.index + m[0].length);
    if (end < 0) return out;
    from = end + close.length;
    open.lastIndex = from;
  }
  return out + text.slice(from);
}

function dropInjected(events: readonly Step[]): Step[] {
  const out: Step[] = [];
  for (const e of events) {
    if ((e.kind === "user" || e.kind === "tool_result") && typeof e.text === "string") {
      const text = stripInjected(e.text);
      if (e.kind === "user" && text.trim() === "") continue;
      out.push(text === e.text ? { ...e } : { ...e, text });
    } else out.push({ ...e });
  }
  return out;
}

const marker = /\[REDACTED:([A-Z_]+)\]/g;

function countMarkers(lines: readonly string[]): Counts {
  const counts: Counts = {};
  for (const line of lines) for (const m of line.matchAll(marker)) bump(counts, m[1] ?? "");
  return counts;
}

function aliasedSteps(steps: readonly Step[], root: string): Step[] {
  const trimmed = forwardSlashes(root).replace(/\/+$/, "");
  const alias = (text: string): string => text.split(trimmed).join(checkoutAlias);
  return steps.map((step) => ({
    ...step,
    ...(step.text === undefined ? {} : { text: alias(step.text) }),
    ...(step.args === undefined ? {} : { args: mapStrings(step.args, alias) }),
    ...(step.path === undefined ? {} : { path: alias(step.path) }),
    ...(step.cwd === undefined ? {} : { cwd: alias(step.cwd) }),
    ...(step.call === undefined ? {} : { call: { name: step.call.name, input: mapStrings(step.call.input, alias) } }),
  }));
}

interface Header {
  readonly format: typeof sessionFormat;
  readonly source: Source;
  readonly client: string;
  readonly detectedClient: Client | null;
  readonly clientVersion: string;
  readonly provider: string;
  readonly model: string;
  readonly repository: string;
  readonly startCommit: string | null;
  readonly endCommit: string | null;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly cleaner: typeof cleanerVersion;
  readonly licence: string | null;
  readonly repoFilesKept: boolean;
  readonly contentGuard: "capped" | "on";
  readonly counts: Counts;
  readonly rules: typeof rulesUrl;
}

const headerCountsReserve = 512;

interface Exported {
  readonly header: Header;
  readonly lines: readonly string[];
}

export function exported(session: Session, checkout: Checkout, machine: Mac, known: Known, identity: Identity, finish: (event: Line) => Line): Exported {
  const keepRepoFiles = checkout.licence !== null && osiLicences.has(checkout.licence);
  const steps = aliasedSteps(session.steps, checkout.root);
  const index = makeRepoIndex(steps, checkout, machine.homeDir);
  const isRepoFile = keepRepoFiles ? index.isRepoFile : () => false;
  const guarded = guardEvents(dropInjected(steps), {
    repoRoot: index.root,
    homeDir: machine.homeDir,
    keepRepoFiles,
    isRepoFile,
    hasFilesUnder: keepRepoFiles ? index.hasFilesUnder : () => false,
    status: index.status,
    names: index.names,
    capped: known.capped,
  });
  const events = cleanEvents(guarded, { ...machine, repoRoot: index.root, keepRepoFiles, isRepoFile, knownSecrets: known.strings }).map(finish);
  const timed = events.map((e) => e.t).filter((t): t is string => typeof t === "string");
  const header: Header = {
    format: sessionFormat,
    source: session.source,
    client: identity.client,
    detectedClient: session.detectedClient,
    clientVersion: identity.clientVersion,
    provider: identity.provider,
    model: identity.model,
    repository: identity.repository,
    startCommit: identity.startCommit,
    endCommit: identity.endCommit,
    startedAt: timed[0] ?? null,
    endedAt: timed.at(-1) ?? null,
    cleaner: cleanerVersion,
    licence: checkout.licence,
    repoFilesKept: keepRepoFiles,
    contentGuard: known.capped ? "capped" : "on",
    counts: {},
    rules: rulesUrl,
  };
  const reserve = lengthOf(JSON.stringify(header)) + headerCountsReserve;
  const lines = events.map((o) => JSON.stringify(o));
  const fitted = truncateToLimit(lines, limitBytes - reserve) ?? lines;
  return { header: { ...header, counts: countMarkers(fitted) }, lines: fitted };
}

export function serialized(found: Exported): string {
  return `${[JSON.stringify(found.header), ...found.lines].join("\n")}\n`;
}

export function sessionIdIn(lines: readonly string[], key: string): string {
  for (const r of parseLines(lines)) {
    const found = r?.[key];
    if (typeof found === "string" && /^[A-Za-z0-9_.-]{1,128}$/.test(found) && found !== "." && !found.includes("..")) return found;
  }
  return "";
}

export function byteSize(text: string): number {
  return lengthOf(text);
}

const commitPattern = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

export function commitOrNull(sha: string | undefined): string | null {
  return sha !== undefined && commitPattern.test(sha) ? sha : null;
}

export function machineOf(support: string): Mac {
  const homeDir = /^(\/Users\/[^/]+|\/home\/[^/]+)\//.exec(support)?.[1] ?? "";
  return { homeDir, userName: baseName(homeDir), env: {} };
}

export function sessionFrom(provider: string, transcript: readonly string[], file: readonly string[]): Session {
  if (provider === "Claude") return file.length > 0 ? { source: "client-file", detectedClient: "claude-code", steps: readClaudeCode(file) } : { source: "agent-written", detectedClient: null, steps: readClaudeCode(transcript) };
  if (provider === "ChatGPT" && file.length > 0) return { source: "client-file", detectedClient: "codex", steps: readCodex(file) };
  return { source: "agent-written", detectedClient: null, steps: readAgentLog(streamLog(transcript)) };
}
