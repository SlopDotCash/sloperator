// spec/tui/index.md, "Story: Run Sloperator in a terminal"
import type { ManagedRuntime } from "effect";
import { Box, Text, useInput, useWindowSize } from "ink";
import { useState, useSyncExternalStore } from "react";
import { type Tone, Words, useDirectory, useQueue, useSloperator } from "@repo/app";
import type { Machine } from "../../gen/tui.effect.vibe";
import { useMachine } from "../../gen/tui.react.ts";
import type { Area } from "../../gen/tui.ts";
import type { Board } from "../board.ts";
import { AccountsArea } from "./AccountsArea.tsx";
import { Boundary } from "./Boundary.tsx";
import { Asked } from "./ask.tsx";
import { AskContext, type Asker, type Question, accepted } from "./asking.ts";
import { ContributorArea } from "./ContributorArea.tsx";
import { DiagnosticsArea } from "./DiagnosticsArea.tsx";
import { stop, useKeys } from "./keys.ts";
import { keyName, toneColor } from "./rows.ts";
import { MaintainerArea, type Place } from "./MaintainerArea.tsx";
import { PinsContext } from "./pins.ts";
import { TracesArea } from "./TracesArea.tsx";

const areas: readonly Area[] = ["Accounts", "Maintainer", "Contributor", "Traces", "Diagnostics"];

function Nav({ area, narrow, tiny }: { area: Area; narrow: boolean; tiny: boolean }) {
  const { world } = useSloperator();
  const needs = useDirectory((directory) => directory.needs);
  const projectIds = useDirectory((directory) => directory.projects.map((entry) => entry.id));
  const phases = Words.useProjectPhases(projectIds);
  const queue = useQueue(world.queue).state;
  const held = useDirectory((directory) => directory.contributor.held);
  const traces = useDirectory((directory) => directory.traces);
  const waiting = Words.useWaitingTraces(traces);
  const badBefore = useDirectory((directory) => (directory.logs.app ?? []).some((line) => line.tone === "Bad"));
  const { working, held: heldProjects } = Words.projectsBusy(phases);
  const mark = (name: Area) => {
    if (name === "Maintainer") return working > 0 ? <Text color="cyan"> ●{working}</Text> : heldProjects > 0 ? <Text color="yellow"> ●</Text> : null;
    if (name === "Contributor" && queue?.on) return held !== "" || queue.hold !== "NotHeld" ? <Text color="yellow"> ●</Text> : queue.current !== "" ? <Text color="cyan"> ●</Text> : null;
    if (name === "Traces" && waiting > 0) return <Text color="yellow"> {waiting}</Text>;
    if (name === "Diagnostics" && badBefore) return <Text color="red"> ●</Text>;
    return null;
  };
  return (
    <Box>
      {narrow ? null : <Text bold color="magenta">Sloperator </Text>}
      {areas.map((name, index) => {
        const count = needs.filter((need) => need.area === name).length;
        return (
          <Text key={name}>
            <Text inverse={name === area} bold={name === area}> {index + 1}{tiny && name !== area ? "" : ` ${narrow && name !== area ? name.slice(0, 4) : name}`}</Text>
            {mark(name)}
            {count > 0 ? <Text color="yellow"> !{count}</Text> : null}
            <Text> </Text>
          </Text>
        );
      })}
    </Box>
  );
}

export interface TerminalProps {
  readonly cell: ManagedRuntime.ManagedRuntime<Machine, unknown>;
  readonly board: Board;
  readonly support: string;
  readonly onQuit: () => void;
}

export function Terminal({ cell, board, support, onQuit }: TerminalProps) {
  const { state, send } = useMachine(cell);
  const { simulated, world } = useSloperator();
  const { columns, rows: height } = useWindowSize();
  const [question, setQuestion] = useState<{ readonly asked: Question; readonly turn: number }>();
  const [turn, setTurn] = useState(0);
  const [dismissedBad, setDismissedBad] = useState(0);
  const [dismissedUnreadable, setDismissedUnreadable] = useState(false);
  const [dismissedKeeper, setDismissedKeeper] = useState(false);
  const pinned = useSyncExternalStore(board.subscribe, board.get);
  const appLogs = useDirectory((directory) => directory.logs.app);
  const asking = state !== undefined && state.asking !== "NotAsking";
  const free = state !== undefined && !asking && !state.quitting;

  const quitNow = () => {
    void send({ type: "quit" });
    onQuit();
  };
  const asker: Asker = {
    ask: (asked) => {
      setTurn(turn + 1);
      setQuestion({ asked, turn: turn + 1 });
      void send({ type: "ask", asking: asked.kind });
    },
    update: (change) => { setQuestion((now) => (now ? { ...now, asked: change(now.asked) } : now)); },
  };
  const answered = () => {
    setQuestion(undefined);
    void send({ type: "answer" });
  };
  const confirmed = async (): Promise<boolean> => {
    setQuestion(undefined);
    return accepted(send({ type: "confirm" }));
  };

  useInput((input, key) => {
    if (key.ctrl && input === "c") quitNow();
  });
  useKeys((input, key) => {
    const name = keyName(input, key);
    const area = areas[Number(name) - 1];
    if (/^[1-5]$/.test(name) && area) {
      void send({ type: "go", area });
      return stop;
    }
    if (name === "?") {
      asker.ask({ kind: "Helping" });
      return stop;
    }
    if (name === "q") {
      asker.ask({ kind: "Confirming", text: "Quit Sloperator?", detail: "The maintainer and contributor loops stop until it is started again.", yes: "quit", run: quitNow });
      return stop;
    }
    if (name === "esc" && state?.project !== "") {
      void send({ type: "leave" });
      return stop;
    }
    if (name === "D") {
      setDismissedBad(appLogs?.length ?? 0);
      setDismissedUnreadable(true);
      setDismissedKeeper(true);
      board.dismiss();
    }
    return undefined;
  }, { isActive: free });

  if (!state) return <Text color="gray">Starting…</Text>;
  const latestBad = appLogs ? [...appLogs].reverse().find((line) => line.tone === "Bad") : undefined;
  const banners: { readonly key: string; readonly tone: Tone; readonly text: string }[] = [];
  if (simulated) banners.push({ key: "demo", tone: "Idle", text: "A demonstration: it signs in to nothing, runs nothing and stores nothing." });
  if (world.directory.unreadable && !dismissedUnreadable) banners.push({ key: "unreadable", tone: "Bad", text: "What Sloperator had stored could not be read, so it started empty. The old copy is kept under “directory.unreadable”. D dismisses." });
  if (latestBad && (appLogs?.length ?? 0) > dismissedBad && state.area !== "Diagnostics") banners.push({ key: "bad", tone: "Bad", text: `✗ ${latestBad.text} · 5 diagnostics · D dismisses` });
  if (pinned.keeperWarning !== "" && !dismissedKeeper) banners.push({ key: "keeper", tone: "Warn", text: `${pinned.keeperWarning} 5 shows where sign-ins are kept · D dismisses.` });
  if (pinned.notice) banners.push({ key: "notice", tone: "Live", text: `${pinned.notice.title}: ${pinned.notice.body}` });
  if (pinned.opened !== "") banners.push({ key: "opened", tone: "Live", text: `Opened in your browser; if nothing opened, open it yourself: ${pinned.opened}` });
  const bannerLines = banners.reduce((total, banner) => total + Math.max(1, Math.ceil(banner.text.length / Math.max(20, columns))), 0);
  const attention = pinned.attention.length > 0 ? pinned.attention.join(" · ") : "";
  const bodyHeight = Math.max(4, height - 1 - bannerLines - (attention === "" ? 1 : 2));
  const shown = question && asking ? question : undefined;
  const fullScreen = shown?.asked.kind === "Reading" || shown?.asked.kind === "Choosing" || shown?.asked.kind === "Helping";
  const areaHeight = shown && !fullScreen ? Math.max(3, bodyHeight - 9) : bodyHeight;
  const place: Place = {
    project: state.project,
    tab: state.tab,
    pick: (project) => void send({ type: "pick", project }),
    flip: () => void send({ type: "flip" }),
    flipBack: () => void send({ type: "flipBack" }),
  };
  const area = (() => {
    switch (state.area) {
      case "Accounts": return <AccountsArea height={areaHeight} active={free} />;
      case "Maintainer": return <MaintainerArea height={areaHeight} active={free} place={place} leave={() => void send({ type: "leave" })} />;
      case "Contributor": return <ContributorArea height={areaHeight} active={free} />;
      case "Traces": return <TracesArea height={areaHeight} active={free} />;
      case "Diagnostics": return <DiagnosticsArea height={areaHeight} active={free} board={board} support={support} />;
      default: {
        const _exhaustive: never = state.area;
        return _exhaustive;
      }
    }
  })();
  return (
    <PinsContext value={board}>
    <AskContext value={asker}>
      <Box flexDirection="column" width={columns} height={height}>
        <Nav area={state.area} narrow={columns < 100} tiny={columns < 70} />
        {banners.map((banner) => <Text key={banner.key} color={toneColor[banner.tone]} wrap="wrap">{banner.text}</Text>)}
        <Box flexDirection="column" height={bodyHeight} overflow="hidden">
          <Box display={fullScreen ? "none" : "flex"} flexDirection="column"><Boundary key={state.area} active={free}>{area}</Boundary></Box>
          {shown ? <Asked key={shown.turn} question={shown.asked} answered={answered} confirmed={confirmed} height={bodyHeight} width={columns} /> : null}
        </Box>
        {attention !== "" ? <Text color="yellow" wrap="truncate-end">Needs you: {attention}</Text> : null}
        <Text color="gray" wrap="truncate-end">1-5 areas · ↑↓ rows · ⏎ open · {state.project !== "" ? "esc back · " : ""}? keys · q quit</Text>
      </Box>
    </AskContext>
    </PinsContext>
  );
}
