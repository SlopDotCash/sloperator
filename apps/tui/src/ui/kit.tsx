import { Box, Text } from "ink";
import { type ReactNode, useRef, useState } from "react";
import type { Tone } from "@repo/app";
import { stop, useKeys } from "./keys.ts";
import { type Action, type Row, hints, keyName, selectable, toneColor } from "./rows.ts";

export function Dot({ tone }: { tone: Tone }) {
  return <Text color={toneColor[tone]}>{tone === "Idle" ? "○" : "●"}</Text>;
}

export function Said({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <Text color={toneColor[tone]}>{children}</Text>;
}

export interface RowsProps {
  readonly rows: readonly Row[];
  readonly height: number;
  readonly active: boolean;
  readonly keys?: readonly Action[];
  readonly empty?: string;
}

export function Rows({ rows, height, active, keys = [], empty = "Nothing here yet" }: RowsProps) {
  const [chosen, setChosen] = useState("");
  const cursorRef = useRef("");
  const choices = rows.filter(selectable);
  const indexOf = (id: string) => Math.max(0, choices.findIndex((row) => row.id === id));
  const focused = choices[indexOf(chosen)];
  const move = (by: number) => {
    if (choices.length === 0) return;
    const next = choices[Math.min(choices.length - 1, Math.max(0, indexOf(cursorRef.current) + by))].id;
    cursorRef.current = next;
    setChosen(next);
  };
  useKeys((input, key) => {
    const name = keyName(input, key);
    if (name === "up" || name === "k") return move(-1);
    if (name === "down" || name === "j") return move(1);
    if (name === "pageup") return move(-Math.max(1, height - 2));
    if (name === "pagedown") return move(Math.max(1, height - 2));
    if (name === "home") return move(-choices.length);
    if (name === "end") return move(choices.length);
    const here = choices[indexOf(cursorRef.current)];
    const chosenAction = name === "enter" ? here?.enter : here?.actions?.find((action) => action.key === name) ?? keys.find((action) => action.key === name);
    if (!chosenAction) return undefined;
    chosenAction.run();
    return stop;
  }, { isActive: active });

  const focusIndex = focused ? rows.indexOf(focused) : -1;
  const lines = (row: Row) => (row.wrap ? 2 : 1);
  const room = Math.max(3, height - 3 - (keys.length > 0 ? 1 : 0));
  let first = 0;
  if (rows.reduce((total, row) => total + lines(row), 0) > room) {
    first = Math.max(0, focusIndex);
    let used = lines(rows[first] ?? { id: "", line: "" });
    while (first > 0 && used + lines(rows[first - 1]) <= Math.ceil(room / 2)) {
      first -= 1;
      used += lines(rows[first]);
    }
  }
  let last = first;
  for (let used = 0; last < rows.length && used + lines(rows[last]) <= room; last += 1) used += lines(rows[last]);
  const shown = rows.slice(first, Math.max(first + 1, last));
  const focusedHints = focused ? hints([...(focused.enter ? [focused.enter] : []), ...(focused.actions ?? [])]) : "";
  return (
    <Box flexDirection="column" height={height} overflow="hidden">
      {rows.length === 0 ? <Text color="gray">{empty}</Text> : null}
      {first > 0 ? <Text color="gray">  ↑ {first} more</Text> : null}
      {shown.map((row) => {
        const isFocused = row === focused;
        return (
          <Box key={row.id} flexDirection="column">
            <Box>
              <Text color={isFocused ? "magenta" : undefined}>{isFocused ? "› " : "  "}</Text>
              {row.heading ? <Text bold>{row.line}</Text> : <Box flexGrow={1}><Text wrap={row.wrap ? "wrap" : "truncate-end"}>{row.line}</Text></Box>}
            </Box>
            {isFocused && focusedHints !== "" ? <Text color="magenta" wrap="truncate-end">    {focusedHints}</Text> : null}
          </Box>
        );
      })}
      {first + shown.length < rows.length ? <Text color="gray">  ↓ {rows.length - first - shown.length} more</Text> : null}
      {keys.length > 0 ? <Box flexGrow={1} alignItems="flex-end"><Text color="magenta" wrap="truncate-end">  {hints(keys)}</Text></Box> : null}
    </Box>
  );
}
