// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
type Swap = readonly [pattern: RegExp, marker: string];

const swaps: readonly Swap[] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED:private-key]"],
  [/\b((?:proxy-)?authorization\s*[:=]\s*["']?)(?:(?:bearer|basic|token)\s+)?[^\s"',;]+/gi, "$1[REDACTED:authorization]"],
  [/\b(x-api-key\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1[REDACTED:authorization]"],
  [/(:\/\/)[^/\s:@]+:[^/\s@]+@/g, "$1[REDACTED:credentials]@"],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, "[REDACTED:github]"],
  [/\bsk-ant-[A-Za-z0-9_-]{16,}/g, "[REDACTED:anthropic]"],
  [/\bsk-[A-Za-z0-9_-]{20,}/g, "[REDACTED:openai]"],
  [/\bxai-[A-Za-z0-9_-]{20,}/g, "[REDACTED:xai]"],
  [/\bAIza[0-9A-Za-z_-]{35,}/g, "[REDACTED:google]"],
  [/\bya29\.[0-9A-Za-z_-]{20,}/g, "[REDACTED:google]"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[REDACTED:aws]"],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, "[REDACTED:slack]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "[REDACTED:jwt]"],
  [/\b([A-Z][A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|KEY|CREDENTIALS?)[A-Z0-9_]*=)(["'])[^"'\n]+\2/g, "$1$2[REDACTED:env]$2"],
  [/\b([A-Z][A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|KEY|CREDENTIALS?)[A-Z0-9_]*=)[^\s"']+/g, "$1[REDACTED:env]"],
  [/(?<![A-Za-z0-9._%+-])(?!git@)[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g, "[REDACTED:email]"],
  [/(?:\/Users|\/home)\/[^/\s"'`:,;)\]]+/g, "~"],
  [/\b[A-Za-z]:\\Users\\[^\\\s"'`:,;)\]]+/g, "~"],
];

export function clean(transcript: string): string {
  return swaps.reduce((text, [pattern, marker]) => text.replace(pattern, marker), transcript);
}
