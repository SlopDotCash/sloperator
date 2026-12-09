import { Text } from "ink";
import { useSyncExternalStore } from "react";
import { Words, appVersion, releases, useDirectory, useSloperator } from "@repo/app";
import type { Board } from "../board.ts";
import { useAsker } from "./asking.ts";
import { logText } from "./clipboard.ts";
import { useCopy } from "./pins.ts";
import { Rows } from "./kit.tsx";
import { type Row } from "./rows.ts";

export function DiagnosticsArea({ height, active, board, support }: { height: number; active: boolean; board: Board; support: string }) {
  const { simulated } = useSloperator();
  const copy = useCopy();
  const asker = useAsker();
  const pinned = useSyncExternalStore(board.subscribe, board.get);
  const lines = useDirectory((directory) => directory.logs.app) ?? [];
  const rows: Row[] = [
    { id: "about", line: <Text><Text bold>Sloperator {appVersion}</Text> <Text color="gray">· terminal · {simulated ? "demonstration: signs in to nothing, runs nothing, stores nothing" : `data in ${support}`}</Text></Text> },
    { id: "keeper", wrap: true, line: <Text color={pinned.keeperWarning === "" ? "gray" : "yellow"}>  {simulated ? "Sign-ins are simulated." : pinned.keeper}{pinned.keeperWarning === "" ? "" : ` ${pinned.keeperWarning}`}</Text> },
    { id: "releases", line: <Text color="gray">  Latest version: {releases}</Text> },
    {
      id: "app/log",
      line: <Text bold>App diagnostics <Text color="gray">· {Words.counted(lines.length, "line")}</Text></Text>,
      ...(lines.length === 0 ? {} : {
        enter: { key: "enter", label: "read it all", run: () => asker.ask({ kind: "Reading", title: "App diagnostics", text: logText(lines) }) },
        actions: [{ key: "y", label: "copy", run: () => { copy(logText(lines), `${lines.length} lines of app diagnostics`); } }],
      }),
    },
  ];
  const room = Math.max(3, height - rows.length - 3);
  for (const [index, line] of lines.slice(-room).entries()) {
    rows.push({ id: `app/${index}`, line: <Text color={line.tone === "Good" ? "green" : line.tone === "Bad" ? "red" : undefined}><Text color="gray">{logText([line]).split(" ")[0]} </Text>{line.text.split("\n")[0]}{line.text.includes("\n") ? " …" : ""}</Text> });
  }
  if (lines.length === 0) rows.push({ id: "app/none", line: <Text color="gray">  Nothing yet</Text> });
  return <Rows rows={rows} height={height} active={active} />;
}
