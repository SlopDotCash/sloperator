// spec/app/contributor/index.md, "Story: Contribute where it pays most"; spec/app/contributor/item.md, "Story: Do everything there is to do"; spec/app/traces/index.md, "Story: Store my traces in slop.cash"
import { Text } from "ink";
import { useCallback, useState } from "react";
import { Contributor, Engine, type FundedEntry, ItemMachine, Words, clock, contributorShown, providerNames, useAct, useBoat, useDirectory, useQueue, useSloperator } from "@repo/app";
import { useAsker } from "./asking.ts";
import { logText } from "./clipboard.ts";
import { useCopy } from "./pins.ts";
import { failureRow } from "./failure.tsx";
import { Dot, Rows, Said } from "./kit.tsx";
import { type Action, type Row } from "./rows.ts";
import { useSlopRows } from "./slop.tsx";
import { useStates } from "./states.ts";

export function ContributorArea({ height, active }: { height: number; active: boolean }) {
  const { world } = useSloperator();
  const copy = useCopy();
  const asker = useAsker();
  const queue = useQueue(world.queue);
  const boat = useBoat(world.boat).state;
  const funded = useDirectory((directory) => directory.funded);
  const traces = useDirectory((directory) => directory.traces);
  const settings = useDirectory((directory) => directory.contributor);
  const accounts = useDirectory((directory) => directory.accounts);
  const kept = useDirectory((directory) => directory.kept);
  const logs = useDirectory((directory) => directory.logs);
  const now = useDirectory((directory) => directory.at);
  const waitingCount = Words.useWaitingTraces(traces);
  const slopRows = useSlopRows(waitingCount);
  const acting = useAct();
  const [picked, setPicked] = useState("");
  const ordered = [...funded].sort((one, other) => other.pool - one.pool || one.id.localeCompare(other.id));
  const shown = ordered.find((project) => project.id === picked) ?? ordered.find((project) => project.id === queue.state?.current);
  const itemCell = useCallback((id: string) => world.item(id), [world]);
  const items = useStates(`items/${shown?.id ?? ""}`, (shown?.items ?? []).map((item) => item.id), itemCell, ItemMachine);
  if (!queue.state) return <Text color="gray">Reading…</Text>;
  const state = queue.state;
  const { act, busy } = acting;
  const running = contributorShown(state, settings.held, now, settings.at);
  const lastStep = state.beat > 0 ? state.beat : settings.at;

  const rows: Row[] = [];
  const headActions: Action[] = [];
  if (queue.can({ type: "setOn", on: !state.on }) && !busy) headActions.push({ key: "o", label: state.on ? "turn off" : "turn on", run: () => void act(Contributor.setOn(!state.on)) });
  rows.push({
    id: "contributor",
    line: <Text><Dot tone={running.tone} /> <Text bold>Contributor</Text> <Said tone={running.tone}>{running.said}</Said>{lastStep > 0 ? <Text color="gray"> · last step {clock(lastStep)}</Text> : null}</Text>,
    actions: headActions,
  });
  if (state.on && state.current === "" && state.open === 0 && funded.length > 0 && running.tone !== "Warn" && running.tone !== "Bad") {
    rows.push({ id: "contributor/dry", line: <Text color="gray">  Nothing left to do in any funded project{settings.next > 0 ? ` · next look ${clock(settings.next)}` : ""}</Text> });
  }
  rows.push(...failureRow("contributor", acting.failed, acting.why));

  const removed = settings.account !== "" && !accounts.some((account) => account.id === settings.account);
  const chosen = accounts.find((account) => account.id === settings.account);
  rows.push({
    id: "settings/account",
    line: <Text>  Account <Text color="cyan">{settings.account === "" ? "the active one" : removed ? <Text color="red">a removed account: choose another</Text> : chosen ? `${providerNames[chosen.provider]} · ${chosen.label}` : settings.account}</Text></Text>,
    enter: { key: "enter", label: "choose", run: () => asker.ask({ kind: "Choosing", title: "Contribute with", options: [{ id: "", label: "The active one" }, ...accounts.map((account) => ({ id: account.id, label: `${providerNames[account.provider]} · ${account.label}` }))], empty: "", pick: (account) => void act(Contributor.configure({ account })) }) },
  });
  rows.push({
    id: "settings/cycle",
    line: <Text>  Cycles across <Text color="cyan">{Words.cycleOptions.find((option) => option.value === settings.cycleScope)?.label ?? settings.cycleScope}</Text> <Text color="gray">when an account runs out</Text></Text>,
    enter: { key: "enter", label: "choose", run: () => asker.ask({ kind: "Choosing", title: "When an account runs out, cycle across", options: Words.cycleOptions.map((option) => ({ id: option.value, label: option.label, detail: option.tip })), empty: "", pick: (picked) => { const cycleScope = Words.cycleOptions.find((option) => option.value === picked)?.value; if (cycleScope && cycleScope !== settings.cycleScope) void act(Contributor.configure({ cycleScope })); } }) },
  });
  rows.push({
    id: "settings/model",
    line: <Text>  Model <Text color="cyan">{settings.model === "" ? "the provider's default" : settings.model}</Text></Text>,
    enter: { key: "enter", label: "change", run: () => asker.ask({ kind: "Typing", label: "Model (empty for the provider's default)", initial: settings.model, done: (model) => void act(Contributor.configure({ model: model.trim() })) }) },
  });
  rows.push({
    id: "settings/prompt",
    line: <Text>  Instructions <Text color="gray">{settings.prompt === "" ? "none" : `${settings.prompt.split("\n")[0] ?? ""}${settings.prompt.includes("\n") ? " …" : ""}`}</Text></Text>,
    enter: { key: "enter", label: "edit", run: () => asker.ask({ kind: "Typing", label: "Instructions for every contribution", initial: settings.prompt, multiline: true, done: (prompt) => void act(Contributor.configure({ prompt })) }) },
  });
  const boatSignedIn = boat?.link === "SignedIn";
  if (boatSignedIn || settings.boxed) {
    const offered = !busy && (settings.boxed || boatSignedIn);
    rows.push({
      id: "settings/boxed",
      line: <Text>  <Text color={settings.boxed ? "green" : "gray"}>{settings.boxed ? "[x]" : "[ ]"}</Text> Run in a container</Text>,
      actions: offered ? [{ key: " ", label: settings.boxed ? "turn off" : "turn on", run: () => void act(Contributor.configure({ boxed: !settings.boxed })) }] : [],
    });
  }
  const sharing = settings.traces && state.traces;
  rows.push({
    id: "settings/traces",
    line: <Text>  <Text color={sharing ? "green" : "gray"}>{sharing ? "[x]" : "[ ]"}</Text> Store contribution traces{waitingCount > 0 ? <Text color="yellow"> · {waitingCount} waiting (4 shows them)</Text> : null}</Text>,
    actions: busy ? [] : [{ key: " ", label: sharing ? "stop storing traces" : "store traces", run: () => void act(Contributor.configure({ traces: !sharing })) }],
  });
  rows.push({ id: "settings/traces-help", wrap: true, line: <Text color="gray">  {Words.traceStorageTip}</Text> });
  rows.push(...slopRows);

  const contributorLog = logs.contributor ?? [];
  if (contributorLog.length > 0) {
    rows.push({
      id: "contributor/log",
      line: <Text><Text bold>Contributor log</Text> <Text color="gray">· {Words.counted(contributorLog.length, "line")} · {contributorLog.at(-1)?.text ?? ""}</Text></Text>,
      enter: { key: "enter", label: "read it", run: () => asker.ask({ kind: "Reading", title: "Contributor log", text: logText(contributorLog) }) },
      actions: [{ key: "y", label: "copy", run: () => { copy(logText(contributorLog), `${contributorLog.length} lines of the contributor log`); } }],
    });
  }

  rows.push({ id: "funded", line: <Text bold>Funded projects <Text color="gray">· best paid first</Text></Text>, heading: true });
  if (ordered.length === 0) rows.push({ id: "funded/none", line: <Text color="gray">  No funded project listed yet.</Text> });
  const standingOf = (project: FundedEntry) =>
    project.id === state.current ? { tone: "Live" as const, label: "In hand" } : project.standing === "Dry" ? { tone: "Idle" as const, label: "Worked dry" } : { tone: "Ok" as const, label: "Has work left" };
  for (const project of ordered) {
    const { tone, label } = standingOf(project);
    const selected = project.id === shown?.id;
    rows.push({
      id: `funded/${project.id}`,
      line: <Text><Dot tone={tone} /> <Text bold={selected}>{project.repo}</Text> <Text color={project.pool > 0 ? "green" : "gray"}>{Words.poolShown(project)}</Text> <Said tone={tone}>{label}</Said><Text color="gray"> · {project.items.length} {project.items.length === 1 ? "item" : "items"}{selected ? " · shown below" : ""}</Text></Text>,
      enter: { key: "enter", label: "show its work", run: () => { setPicked(project.id); } },
    });
  }
  if (shown) {
    rows.push({ id: "inventory", line: <Text bold>Work in {shown.repo}</Text>, heading: true });
    if (shown.items.length === 0) rows.push({ id: "inventory/none", line: <Text color="gray">  {shown.inventoried ? "Nothing to do here" : "No inventory yet"}</Text> });
    const fees = (kept[`contributor/${shown.id}/fees`] ?? "").split(",");
    for (const { kind, label } of Words.kinds) {
      const ofKind = shown.items.filter((item) => item.kind === kind);
      if (ofKind.length === 0) continue;
      rows.push({ id: `inventory/${kind}`, line: <Text color="gray">  {label} · {ofKind.length}</Text>, heading: true });
      for (const item of ofKind) {
        const itemState = items.get(item.id);
        if (!itemState) continue;
        const { tone, label: said } = Words.shownOf(itemState);
        const fee = Words.pullOf(item) > 0 && fees.includes(String(Words.pullOf(item)));
        const href = item.result || item.url;
        rows.push({
          id: `item/${item.id}`,
          line: <Text>    <Dot tone={tone} /> <Said tone={tone}>{said}</Said> {item.title}{fee ? <Text color="yellow"> · fee asked: {Words.feeAsked}</Text> : null}{itemState.attempts > 0 ? <Text color="gray"> · {Words.counted(itemState.attempts, "try", "tries")}</Text> : null}</Text>,
          actions: href !== "" ? [{ key: "o", label: "open on GitHub", run: () => void act(Engine.opened(href)) }] : [],
          ...(fee ? { wrap: true } : {}),
        });
      }
    }
    const projectLog = logs[`contributor/${shown.id}`] ?? [];
    if (projectLog.length > 0) {
      rows.push({
        id: "inventory/log",
        line: <Text>  Log of {shown.repo} <Text color="gray">· {Words.counted(projectLog.length, "line")} · {projectLog.at(-1)?.text ?? ""}</Text></Text>,
        enter: { key: "enter", label: "read it", run: () => asker.ask({ kind: "Reading", title: `Log of ${shown.repo}`, text: logText(projectLog) }) },
        actions: [{ key: "y", label: "copy", run: () => { copy(logText(projectLog), `${projectLog.length} lines of the log of ${shown.repo}`); } }],
      });
    }
  }
  return <Rows rows={rows} height={height} active={active} />;
}
