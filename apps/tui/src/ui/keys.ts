// spec/tui/index.md, "Story: Run Sloperator in a terminal"
import { type Key, useInput } from "ink";

export const stop = Symbol("stop");

export function eachKey(input: string, key: Key): readonly (readonly [string, Key])[] {
  const typed = [...input];
  if (typed.length <= 1 || key.ctrl || key.meta) return [[input, key]];
  return typed.flatMap((one, index) => {
    if (one === "\n" && typed[index - 1] === "\r") return [];
    if (one === "\r" || one === "\n") return [["", { ...key, return: true }]];
    if (one === "\t") return [["", { ...key, tab: true }]];
    if (one === "\u007f" || one === "\b") return [["", { ...key, backspace: true }]];
    return [[one, { ...key, shift: /[A-Z]/.test(one) }]];
  });
}

export function useKeys(handler: (input: string, key: Key) => unknown, options?: { readonly isActive?: boolean }): void {
  useInput((input, key) => {
    for (const [one, oneKey] of eachKey(input, key)) if (handler(one, oneKey) === stop) return;
  }, options);
}
