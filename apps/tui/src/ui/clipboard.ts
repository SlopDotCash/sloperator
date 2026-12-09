import { spawnSync } from "node:child_process";
import { clock } from "@repo/app";

const tools: readonly (readonly [string, readonly string[], (env: NodeJS.ProcessEnv) => boolean])[] = [
  ["pbcopy", [], () => process.platform === "darwin"],
  ["wl-copy", [], (env) => (env.WAYLAND_DISPLAY ?? "") !== ""],
  ["xclip", ["-selection", "clipboard"], (env) => (env.DISPLAY ?? "") !== ""],
  ["xsel", ["--clipboard", "--input"], (env) => (env.DISPLAY ?? "") !== ""],
];

export function copied(out: { write(text: string): unknown }, text: string): string {
  const inner = `\u001b]52;c;${Buffer.from(text, "utf8").toString("base64")}\u0007`;
  out.write((process.env.TMUX ?? "") !== "" ? `\u001bPtmux;\u001b${inner}\u001b\\` : inner);
  for (const [program, args, usable] of tools) {
    if (!usable(process.env)) continue;
    const said = spawnSync(program, args, { input: text, stdio: ["pipe", "ignore", "ignore"], timeout: 5000 });
    if (said.status === 0) return `with ${program}`;
  }
  return "through the terminal (OSC 52); if nothing was copied, your terminal does not allow it: read it with ⏎ and select it instead";
}

export const logText = (lines: readonly { readonly at: number; readonly text: string }[]): string =>
  lines.map((line) => `${clock(line.at)} ${line.text}`).join("\n");
