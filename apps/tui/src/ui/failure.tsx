import { Text } from "ink";
import { Words } from "@repo/app";
import type { Row } from "./rows.ts";

export function failureText(tag: string, why: string): string {
  if (tag === "") return "";
  const known = Words.failures[tag];
  if (known === undefined) return why === "" ? "That did not work" : why;
  return why === "" ? known : `${known}: ${why}`;
}

export function failureRow(id: string, tag: string, why: string): Row[] {
  const text = failureText(tag, why);
  return text === "" ? [] : [{ id: `${id}/failed`, line: <Text color="red">✗ {text}</Text>, wrap: true }];
}
