// spec/app/slop/index.md, "Story: Sign in to slop.cash"
import { Text } from "ink";
import { Engine, Slop, Traces, Words, useAct, useDirectory, useSloperator, useSlop } from "@repo/app";
import { failureRow } from "./failure.tsx";
import { Dot } from "./kit.tsx";
import { type Action, type Row } from "./rows.ts";

const countdown = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function useSlopRows(waitingCount: number): Row[] {
  const { world, engine } = useSloperator();
  const { state } = useSlop(world.slop);
  const page = useDirectory((directory) => directory.pairing.slop.url);
  const at = useDirectory((directory) => directory.at);
  const { act, busy, failed, why, cancel } = useAct();
  if (!state) return [];
  const { granted, asking, offered, allowed, waitingLabel } = Words.slopApproval(state, at, waitingCount);
  if (waitingCount === 0 && !asking) return [];
  const actions: Action[] = [];
  if (asking && page !== "") actions.push({ key: "o", label: "open slop.cash", run: () => { engine.runFork(Engine.opened(page)); } });
  if (asking) actions.push({ key: "x", label: "cancel", run: () => { cancel(); void act(Slop.giveUp()); } });
  if (offered && allowed && !busy) actions.push({ key: "A", label: "approve on slop.cash", run: () => void act(Traces.approve()) });
  return [
    {
      id: "slop",
      wrap: true,
      line: <Text><Dot tone={granted ? "Ok" : asking ? "Live" : "Warn"} /> {granted ? `slop.cash approved · ${countdown(state.until - at)} left` : asking ? <>Waiting for your approval on slop.cash{page !== "" ? <>: <Text color="cyan">{page}</Text></> : null}</> : waitingLabel}</Text>,
      actions,
    },
    ...failureRow("slop", failed, why),
  ];
}
