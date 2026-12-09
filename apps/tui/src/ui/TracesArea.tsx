// spec/app/traces/index.md, "Story: Store my traces in slop.cash"
import { Text } from "ink";
import { useCallback, useState } from "react";
import { Engine, TraceMachine, TraceSpec, Traces, Words, useAct, useDirectory, useSloperator } from "@repo/app";
import { useAsker } from "./asking.ts";
import { failureRow } from "./failure.tsx";
import { Dot, Rows, Said } from "./kit.tsx";
import { type Action, type Row } from "./rows.ts";
import { useSlopRows } from "./slop.tsx";
import { useStates } from "./states.ts";

export function TracesArea({ height, active }: { height: number; active: boolean }) {
  const { world } = useSloperator();
  const asker = useAsker();
  const traces = useDirectory((directory) => directory.traces);
  const at = useDirectory((directory) => directory.at);
  const waitingCount = Words.useWaitingTraces(traces);
  const slopRows = useSlopRows(waitingCount);
  const acting = useAct();
  const [expanded, setExpanded] = useState<readonly string[]>([]);
  const traceCell = useCallback((id: string) => world.trace(id), [world]);
  const states = useStates("traces", traces.map((entry) => entry.id), traceCell, TraceMachine);
  const { act, busy } = acting;

  const rows: Row[] = [...slopRows, ...failureRow("traces", acting.failed, acting.why)];
  if (traces.length === 0) rows.push({ id: "traces/none", line: <Text color="gray">No runs yet. Each run's trace is kept here, cleaned of secrets.</Text> });
  for (const entry of traces) {
    const state = states.get(entry.id);
    if (!state) continue;
    const now = Words.traceStanding(state, entry);
    const shown = Words.traceShown[now];
    const ref = Words.traceRef(entry);
    const hasReason = (now === "Refused" || now === "Withheld") && entry.why !== "";
    const open = expanded.includes(entry.id);
    const actions: Action[] = [];
    if (hasReason) actions.push({ key: "w", label: open ? "hide why" : "why", run: () => { setExpanded(open ? expanded.filter((id) => id !== entry.id) : [...expanded, entry.id]); } });
    if (entry.url !== "") actions.push({ key: "o", label: "open its pull request", run: () => void act(Engine.opened(entry.url)) });
    const contributing = entry.kind === "Contributor" && (state.linked || state.stage === "Recording");
    if (contributing && TraceSpec.enabled(state, { type: "withhold" }) && !busy) actions.push({ key: "h", label: "withhold", run: () => void act(Traces.withhold(entry.id)) });
    if (contributing && TraceSpec.enabled(state, { type: "shareAgain" }) && !busy) actions.push({ key: "s", label: "share with slop.cash", run: () => void act(Traces.share(entry.id)) });
    if (TraceSpec.enabled(state, { type: "discard" }) && !busy) {
      const stored = state.stage === "Stored";
      actions.push({ key: "x", label: "remove from this computer", run: () => asker.ask({
        kind: "Confirming",
        text: `Remove ${ref} from this computer?`,
        detail: stored ? "Deletes the cleaned trace copy on this computer. What slop.cash already holds is permanent and stays there." : "Deletes the cleaned trace file from this computer.",
        yes: "remove",
        run: () => void act(Traces.remove(entry.id)),
      }) });
    }
    rows.push({
      id: `trace/${entry.id}`,
      line: <Text><Dot tone={shown.tone} /> <Said tone={shown.tone}>{Words.traceChips[now]}</Said> {ref} <Text color="gray">· {entry.kind} · {Words.traceAge(at - entry.at)} · {Words.traceSize(entry.bytes)} · {hasReason ? `${shown.label} · ${entry.why}` : shown.label}</Text></Text>,
      ...(TraceSpec.onThisMac(state) && !busy ? { enter: { key: "enter", label: "open", run: () => {
        void act(Traces.read(entry.id)).then((text) => {
          if (text !== undefined) asker.ask({ kind: "Reading", title: ref, about: `${Words.traceSize(entry.bytes)} · ${Traces.mediaOf(entry)} · sha256 ${entry.sha256}`, text });
        });
      } } } : {}),
      actions,
    });
    if (open && hasReason) rows.push({ id: `trace/${entry.id}/why`, wrap: true, line: <Text color="gray">    {entry.why}</Text> });
  }
  return <Rows rows={rows} height={height} active={active} />;
}
