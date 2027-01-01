// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"; spec/app/traces/index.md, "Every kept trace is cleaned, whether or not it will be stored"
import { isLine, type Line } from "./session.ts";
type Swap = readonly [pattern: RegExp, marker: string, kind: string, keep?: (found: string) => boolean];

const credential = "[REDACTED:CREDENTIAL]";

const edge = String.raw`(?:(?<=\\[nrtbf])|(?<![A-Za-z0-9_\\]))`;
const unmarked = String.raw`(?!\[REDACTED)`;
const plain = String.raw`(?!(?:true|false|null|undefined)\b)(?![0-9.]+(?![^\s"',;\\{}[\]]))`;
const value = String.raw`[^\s"',;\\{}[\]]+`;
const named = String.raw`[A-Za-z0-9_.-]*?(?:passw(?:or)?d|passphrase|_pass\b|_pass_|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credentials?|session[_-]?key)[A-Za-z0-9_.-]*`;
const separated = String.raw`(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?`;
const shaped = (source: string, flags = "g"): RegExp => new RegExp(source, flags);

const classOf = (letter: string): number => (/[A-Z]/.test(letter) ? 0 : /[a-z]/.test(letter) ? 1 : /[0-9]/.test(letter) ? 2 : 3);

function worded(found: string): boolean {
  const letters = [...found.replace(/[^A-Za-z0-9]/g, "")];
  const turns = letters.filter((letter, index) => index > 0 && classOf(letter) !== classOf(letters[index - 1] ?? letter)).length;
  return turns < letters.length * 0.4;
}

const block: Swap = [/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, credential, "private-key"];

function notBasicCredentials(found: string): boolean {
  const token = found.replace(/^basic\s+/i, "").replace(/=+$/, "");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let bits = 0;
  let value = 0;
  for (const letter of token) {
    const digit = alphabet.indexOf(letter);
    if (digit < 0) return true;
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (((value >> bits) & 0xff) === 0x3a) return false;
    }
  }
  return true;
}

const swaps: readonly Swap[] = [
  block,
  [shaped(`${edge}((?:proxy-)?authorization${separated})(?!(?:(?:bearer|basic|token)\\s+)?\\[REDACTED)(?:(?:bearer|basic|token)\\s+)?${value}`, "gi"), "$1[REDACTED:CREDENTIAL]", "authorization"],
  [shaped(`${edge}((?:x-api-key|x-goog-api-key|api-key)${separated})${unmarked}${value}`, "gi"), "$1[REDACTED:CREDENTIAL]", "authorization"],
  [shaped(`${edge}(bearer\\s+)${unmarked}[A-Za-z0-9._~+/=-]{16,}`, "gi"), "$1[REDACTED:CREDENTIAL]", "authorization"],
  [shaped(`${edge}(basic\\s+)${unmarked}[A-Za-z0-9+/]{12,}={0,2}`, "gi"), "$1[REDACTED:CREDENTIAL]", "authorization", notBasicCredentials],
  [shaped(`((?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,30}:\\/\\/)${unmarked}(?:[^\\s/@:"'\\\\]+:[^\\s/@"'\\\\]+|[^\\s/@:"'\\\\]{16,})@`, "gi"), "$1[REDACTED:CREDENTIAL]@", "credentials"],
  [shaped(`${edge}(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,})`), credential, "git-host"],
  [shaped(`${edge}sk-ant-[A-Za-z0-9_-]{16,}`), credential, "anthropic"],
  [shaped(`${edge}sk-[A-Za-z0-9_-]{20,}`), credential, "openai"],
  [shaped(`${edge}(?:[sr]k|pk)_(?:live|test)_[A-Za-z0-9]{16,}|${edge}whsec_[A-Za-z0-9]{20,}`), credential, "stripe"],
  [shaped(`${edge}xai-[A-Za-z0-9_-]{20,}`), credential, "xai"],
  [shaped(`${edge}AIza[0-9A-Za-z_-]{35,}`), credential, "google"],
  [shaped(`${edge}ya29\\.[0-9A-Za-z_-]{20,}`), credential, "google"],
  [shaped(`${edge}1(?:\\\\?\\/){2}[0-9A-Za-z_-]{20,}`), credential, "google"],
  [shaped(`${edge}(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Z])`), credential, "aws"],
  [shaped(`${edge}xox[abposr]-[A-Za-z0-9-]{10,}`), credential, "slack"],
  [shaped(`${edge}(?:npm|hf)_[A-Za-z0-9]{20,}`), credential, "registry"],
  [shaped(`${edge}eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}`), credential, "jwt"],
  [shaped(`${edge}(${named}\\s*[:=]\\s*)(["'])${unmarked}[^"'\\n\\\\]+\\2`, "gi"), "$1$2[REDACTED:CREDENTIAL]$2", "secret"],
  [shaped(`${edge}(${named}${separated})${unmarked}${plain}${value}`, "gi"), "$1[REDACTED:CREDENTIAL]", "secret"],
  [shaped(`${edge}(?:_authToken|_auth|_password)=${unmarked}${value}`, "gi"), credential, "secret"],
  [shaped(String.raw`(?:(?<=\\[nrtbf])|(?<![A-Za-z0-9+/_=\\-]))(?=[A-Za-z0-9+/_=-]*[A-Z])(?=[A-Za-z0-9+/_=-]*[a-z])(?=[A-Za-z0-9+/_=-]*[0-9])[A-Za-z0-9+/_=-]{32,}(?![A-Za-z0-9+/_=-])`), credential, "key-shaped", worded],
  [/(?<![A-Za-z0-9._%+-])(?!git@)[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-])/g, "[REDACTED:EMAIL]", "email"],
  [/(?:\/Users|\/home|\/root)\/[^/\s"'`:,;)\]\\]+/g, "[REDACTED:LOCAL_PATH]", "home-path"],
  [/(?<![A-Za-z0-9])[A-Za-z]:\\{1,2}Users\\{1,2}[^\\\s"'`:,;)\]]+/g, "[REDACTED:LOCAL_PATH]", "home-path"],
];

const swept = (text: string): string => swaps.reduce((done, [pattern, marker, , keep]) => (keep ? done.replace(pattern, (found) => (keep(found) ? found : marker)) : done.replace(pattern, marker)), text);

const allKindsCount = new Set(swaps.map((swap) => swap[2])).size;

function found([pattern, , , keep]: Swap, text: string): boolean {
  pattern.lastIndex = 0;
  let match = pattern.exec(text);
  while (match !== null) {
    if (!keep?.(match[0])) return true;
    if (match[0].length === 0) pattern.lastIndex += 1;
    match = pattern.exec(text);
  }
  return false;
}

function parsed(line: string): { readonly value: unknown } | undefined {
  if (!/^\s*[[{"]/.test(line)) return undefined;
  try {
    return { value: JSON.parse(line) };
  } catch {
    return undefined;
  }
}

function mapped(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) return value.map((each) => mapped(each, change));
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([name, each]) => [name, mapped(each, change)]));
  return value;
}

function scrubbed(text: string): string {
  return text.replace(block[0], block[1]).split("\n").map((line) => {
    const json = parsed(line);
    return swept(json ? JSON.stringify(mapped(json.value, scrubbed)) : line);
  }).join("\n");
}

function scanFlat(piece: string, kinds: Set<string>): void {
  for (const swap of swaps) {
    if (kinds.has(swap[2])) continue;
    if (found(swap, piece)) {
      kinds.add(swap[2]);
      if (kinds.size >= allKindsCount) return;
    }
  }
}

function scanValue(value: unknown, kinds: Set<string>): void {
  if (kinds.size >= allKindsCount) return;
  if (typeof value === "string") {
    scanText(value, kinds);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      scanValue(item, kinds);
      if (kinds.size >= allKindsCount) return;
    }
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) {
      scanValue(item, kinds);
      if (kinds.size >= allKindsCount) return;
    }
  }
}

function scanText(text: string, kinds: Set<string>): void {
  if (kinds.size >= allKindsCount) return;
  if (!kinds.has(block[2]) && text.includes("-----BEGIN ") && found(block, text)) {
    kinds.add(block[2]);
    if (kinds.size >= allKindsCount) return;
  }
  let start = 0;
  while (start <= text.length) {
    const end = text.indexOf("\n", start);
    const line = end === -1 ? text.slice(start) : text.slice(start, end);
    scanFlat(line, kinds);
    if (kinds.size >= allKindsCount) return;
    const json = parsed(line);
    if (json) {
      scanValue(json.value, kinds);
      if (kinds.size >= allKindsCount) return;
    }
    if (end === -1) break;
    start = end + 1;
  }
}

export function leaks(text: string): string[] {
  const kinds = new Set<string>();
  scanText(text, kinds);
  return [...kinds];
}

export function clean(transcript: string): string {
  return scrubbed(transcript.replace(block[0], block[1]))
    .split("\n")
    .map((line) => (leaks(line).length === 0 ? line : "[REDACTED:UNVERIFIED]"))
    .join("\n");
}

const unverified = "[REDACTED:UNVERIFIED]";

export function cleanLine(line: Line): Line {
  const again = parsed(clean(JSON.stringify(line)))?.value;
  if (isLine(again) && again.kind === line.kind) return again;
  return { ...line, ...(line.text === undefined ? {} : { text: unverified }), ...(line.args === undefined ? {} : { args: unverified }), ...(line.path === undefined ? {} : { path: unverified }) };
}
