// spec/app/traces/index.md, "Story: Store my traces in slop.cash"
import { Text } from "ink";
import { useCallback, useState } from "react";
import { Engine, TraceMachine, Traces, Words, useAct, useDirectory, useSloperator } from "@repo/app";
import { type Question, useAsker } from "./asking.ts";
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
  const consent = Words.useTraceConsent();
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
    const choices = Words.traceChoices(state, entry, consent);
    const now = choices.standing;
    const shown = Words.traceShown[now];
    const ref = Words.traceRef(entry);
    const hasReason = choices.why !== "";
    const open = expanded.includes(entry.id);
    const actions: Action[] = [];
    if (hasReason) actions.push({ key: "w", label: open ? "hide why" : "why", run: () => { setExpanded(open ? expanded.filter((id) => id !== entry.id) : [...expanded, entry.id]); } });
    if (entry.url !== "") actions.push({ key: "o", label: "open its pull request", run: () => void act(Engine.opened(entry.url)) });
    if (choices.withhold && !busy) actions.push({ key: "h", label: "withhold", run: () => void act(Traces.withhold(entry.id)) });
    if (choices.share && !busy) actions.push({ key: "s", label: "share with slop.cash", run: () => void act(Traces.share(entry.id)) });
    if (choices.remove && !busy) {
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
      line: <Text><Dot tone={shown.tone} /> <Said tone={shown.tone}>{Words.traceChips[now]}</Said> {ref} <Text color="gray">· {entry.kind} · {Words.traceAge(at - entry.at)} · {Words.traceSize(entry.bytes)} · {choices.subtitle}</Text></Text>,
      ...(choices.open && !busy ? { enter: { key: "enter", label: "open", run: () => {
        const reading: Question = { kind: "Reading", title: ref, text: "Reading…" };
        asker.ask(reading);
        void act(Traces.read(entry.id)).then((text) => {
          asker.update(reading, text === undefined
            ? { ...reading, text: "Could not read this trace. Press Esc for details." }
            : { ...reading, about: `${Words.traceSize(entry.bytes)} · ${Traces.mediaOf(entry)} · sha256 ${entry.sha256}`, text });
        });
      } } } : {}),
      actions,
    });
    if (open && hasReason) rows.push({ id: `trace/${entry.id}/why`, wrap: true, line: <Text color="gray">    {entry.why}</Text> });
  }
  return <Rows rows={rows} height={height} active={active} />;
}
