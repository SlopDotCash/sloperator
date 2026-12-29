import type { Key } from "ink";
import type { ReactNode } from "react";
import type { Tone } from "@repo/app";

export const toneColor: Record<Tone, string> = { Ok: "green", Warn: "yellow", Bad: "red", Idle: "gray", Live: "cyan", Info: "blue" };

export function meter(used: number, width = 10): string {
  if (Number.isNaN(used) || used < 0) return `${"·".repeat(width)}   –`;
  const spent = Math.round(Math.min(100, Math.max(0, used)));
  const filled = Math.round((spent / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)} ${String(spent).padStart(3)}%`;
}

export const meterTone = (used: number): Tone => (used >= 100 ? "Bad" : used >= 80 ? "Warn" : "Ok");

export interface Action {
  readonly key: string;
  readonly label: string;
  readonly run: () => void;
}

export interface Row {
  readonly id: string;
  readonly line: ReactNode;
  readonly actions?: readonly Action[];
  readonly enter?: Action;
  readonly heading?: boolean;
  readonly wrap?: boolean;
}

export const keyName = (input: string, key: Key): string => {
  if (key.return) return "enter";
  if (key.escape) return "esc";
  if (key.tab) return key.shift ? "shift-tab" : "tab";
  if (key.upArrow) return "up";
  if (key.downArrow) return "down";
  if (key.leftArrow) return "left";
  if (key.rightArrow) return "right";
  if (key.pageUp) return "pageup";
  if (key.pageDown) return "pagedown";
  if (key.home) return "home";
  if (key.end) return "end";
  if (key.backspace) return "backspace";
  if (key.delete) return "delete";
  if (key.ctrl && input.length === 1) return `ctrl-${input.toLowerCase()}`;
  return input;
};

const shownKey = (key: string): string => (key === "enter" ? "⏎" : key === "esc" ? "esc" : key === " " ? "space" : key);

export function hints(actions: readonly Action[]): string {
  return actions.map((action) => `${shownKey(action.key)} ${action.label}`).join(" · ");
}

export const selectable = (row: Row): boolean => !row.heading && ((row.actions?.length ?? 0) > 0 || row.enter !== undefined);

