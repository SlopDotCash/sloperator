// spec/app/maintainer/index.md, "Story: Follow a repository I maintain"; spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/maintainer/pr.md, "Story: Review, fix, finish and merge"; spec/app/maintainer/ci.md, "Story: Keep CI green on the branches I chose"; spec/app/maintainer/issue.md, "Story: Watch issues and fix real bugs automatically"; spec/tui/index.md, "An open project shows one tab at a time: pull requests in progress, merged, closed, its issues, or its log"
import { Exit } from "effect";
import { Text } from "ink";
import { useCallback, useState } from "react";
import { type AccountEntry, type Acting, Accounts, Boat, BoatSpec, BoxSpec, CiMachine, CiSpec, Engine, GitHub, IssueMachine, IssueSpec, Maintainer, PrMachine, PrSpec, type ProjectEntry, ProjectMachine, ProjectSpec, type Provider, type PullEntry, type Repository, Words, dollars, failureOf, lasting, projectTold, providerNames, pullStageMeta, useAct, useBoat, useBox, useDirectory, useGitHub, useLocalGitHub, useProject, useRoster, useSloperator } from "@repo/app";
import { type Tab, nextTab, previousTab } from "../../gen/tui.ts";
import { type Asker, useAsker } from "./asking.ts";
import { logText } from "./clipboard.ts";
import { failureRow, failureText } from "./failure.tsx";
import { Dot, Rows, Said } from "./kit.tsx";
import { useCopy } from "./pins.ts";
import { type Action, type Row } from "./rows.ts";
import { useStates } from "./states.ts";

export interface Place {
  readonly project: string;
  readonly tab: Tab;
  pick(this: void, project: string): void;
  flip(this: void): void;
  flipBack(this: void): void;
}

const custom = "__custom__";

function ProjectList({ height, active, place }: { height: number; active: boolean; place: Place }) {
  const { world, engine } = useSloperator();
  const asker = useAsker();
  const projects = useDirectory((directory) => directory.projects);
  const at = useDirectory((directory) => directory.at);
  const github = useGitHub(world.github).state;
  const acting = useAct();
  const projectCell = useCallback((id: string) => world.project(id), [world]);
  const pullCell = useCallback((key: string) => world.pull(key.slice(0, key.lastIndexOf("#")), Number(key.slice(key.lastIndexOf("#") + 1))), [world]);
  const states = useStates("projects", projects.map((entry) => entry.id), projectCell, ProjectMachine);
  const pulls = useStates("project-pulls", projects.flatMap((entry) => entry.pulls.map((pull) => `${entry.id}#${pull.number}`)), pullCell, PrMachine);
  const follow = (repo: Repository) => {
    void acting.act(Maintainer.follow(repo)).then((followed) => { if (followed !== undefined) place.pick(followed); });
  };
  const offer = () => {
    acting.clear();
    const emptyTitle = !github?.active
      ? "Sign in to a GitHub account that maintains a repository"
      : projects.length > 0 ? "All maintainable repositories are already followed" : "No repositories this GitHub account may merge";
    asker.ask({ kind: "Choosing", title: "Follow a repository", options: undefined, empty: emptyTitle, filter: true, pick: () => undefined });
    void engine.runPromiseExit(Maintainer.candidates()).then((exit) => {
      const repos = Exit.isSuccess(exit) ? exit.value : [];
      const failed = Exit.isFailure(exit) ? failureOf(exit.cause) : undefined;
      asker.update((question) => (question.kind === "Choosing" && question.title === "Follow a repository"
        ? { ...question, failed: failed === undefined || failed.tag === "" ? undefined : failureText(failed.tag, failed.why), options: repos.map((repo) => ({ id: repo.id, label: repo.id, detail: `${repo.base}${repo.isPrivate ? " · private" : ""}` })), pick: (id) => { const repo = repos.find((each) => each.id === id); if (repo) follow(repo); } }
        : question));
    });
  };
  const rows: Row[] = [];
  rows.push(...failureRow("maintainer", acting.failed, acting.why));
  if (projects.length === 0) rows.push({ id: "none", line: <Text color="gray">Follow a repository you maintain: press f.</Text> });
  for (const entry of projects) {
    const state = states.get(entry.id);
    if (!state) continue;
    const seen = ProjectSpec.shown(state, at);
    const { tone, label } = Words.shownAs[seen];
    const stages = new Map(entry.pulls.flatMap((pull) => { const pr = pulls.get(`${entry.id}#${pull.number}`); return pr ? [[pull.number, pr.stage] as const] : []; }));
    const { countsSummary, waitingCount } = Words.projectCounts(entry.pulls, stages);
    rows.push({
      id: `project/${entry.id}`,
      line: <Text><Dot tone={tone} /> <Text bold>{entry.id}</Text> <Said tone={tone}>{label}</Said>{countsSummary !== "" ? <Text color={waitingCount > 0 ? "yellow" : "gray"}> {countsSummary}</Text> : null} <Text color="gray">· {projectTold(state, at, entry.doing)}</Text></Text>,
      enter: { key: "enter", label: "open", run: () => { place.pick(entry.id); } },
    });
  }
  return <Rows rows={rows} height={height} active={active} keys={[{ key: "f", label: "follow a repository", run: offer }]} />;
}

const tabNames: Record<Tab, string> = { InProgress: "In progress", Merged: "Merged", ClosedPulls: "Closed", Issues: "Issues", Logs: "Log" };
const tabOrder: readonly Tab[] = ["InProgress", "Merged", "ClosedPulls", "Issues", "Logs"];

interface SettingsFacts {
  readonly id: string;
  readonly state: ProjectSpec.Project;
  readonly accounts: readonly AccountEntry[];
  readonly asker: Asker;
  readonly acting: Acting;
  readonly can: ReturnType<typeof useProject>["can"];
  readonly boatOffered: boolean;
}

function settingsRows({ id, state, accounts, asker, acting, can, boatOffered }: SettingsFacts): Row[] {
  const rows: Row[] = [];
    const listed = Accounts.cycleProviders.filter((each) => each === state.provider || accounts.some((account) => account.provider === each));
    const offeredProviders = listed.length > 0 ? listed : Accounts.cycleProviders;
    const save = (provider: Provider, account: string, model: string) => void acting.act(Maintainer.setAgent(id, provider, account, model.trim()));
    const chooseModel = (provider: Provider, account: string) => asker.ask({
      kind: "Choosing",
      title: `Model for ${providerNames[provider]}`,
      options: [...Words.models[provider].map((model) => ({ id: model, label: model })), { id: custom, label: "Custom…" }],
      empty: "No models",
      pick: (model) => {
        if (model !== custom) return save(provider, account, model);
        asker.ask({ kind: "Typing", label: "Model name", initial: Words.models[provider].includes(state.model) ? "" : state.model, done: (typed) => { if (typed.trim() !== "") save(provider, account, typed); } });
      },
    });
    const starts = offeredProviders.flatMap((provider) => [
      { id: `${provider}:`, label: `Active ${providerNames[provider]}` },
      ...accounts.filter((account) => account.provider === provider).map((account) => ({ id: `${provider}:${account.id}`, label: `${providerNames[provider]} · ${account.label}` })),
    ]);
    const providerAccounts = accounts.filter((account) => account.provider === state.provider);
    const removedAccount = state.account !== "" && !providerAccounts.some((account) => account.id === state.account);
    rows.push({
      id: "settings/agent",
      line: <Text>  Starts with <Text color="cyan">{state.account === "" ? `Active ${providerNames[state.provider]}` : removedAccount ? <Text color="red">a removed account: choose another</Text> : `${providerNames[state.provider]} · ${providerAccounts.find((account) => account.id === state.account)?.label ?? ""}`}</Text> · cycles <Text color="cyan">{Words.cycleShort[state.cycleScope]}</Text> · {state.model === "" ? <Text color="yellow">choose a model</Text> : state.model}</Text>,
      actions: [
        { key: "a", label: "start with", run: () => asker.ask({ kind: "Choosing", title: "Start with", options: starts, empty: "No subscriptions", pick: (picked) => {
          const [named = "", account = ""] = picked.split(":");
          const provider = Accounts.cycleProviders.find((each) => each === named);
          if (!provider || (provider === state.provider && account === state.account)) return;
          save(provider, account, provider === state.provider && state.model !== "" ? state.model : Words.models[provider][0] ?? "");
        } }) },
        { key: "c", label: "cycle across", run: () => asker.ask({ kind: "Choosing", title: "When an account runs out, cycle across", options: Words.cycleOptions.map((option) => ({ id: option.value, label: option.label, detail: option.tip })), empty: "", pick: (picked) => { const scope = Words.cycleOptions.find((option) => option.value === picked)?.value; if (scope && scope !== state.cycleScope) void acting.act(Maintainer.setCycleScope(id, scope)); } }) },
        { key: "m", label: "model", run: () => chooseModel(state.provider, state.account) },
      ],
    });
    const prompt = (key: string, title: string, value: string, none: string, saveText: (text: string) => void): Row => ({
      id: `settings/${key}`,
      line: <Text>  {title} <Text color="gray">{value === "" ? none : `${value.split("\n")[0] ?? ""}${value.includes("\n") ? " …" : ""}`}</Text></Text>,
      enter: { key: "enter", label: `edit ${title.toLowerCase()}`, run: () => asker.ask({ kind: "Typing", label: `${title} for ${id}`, initial: value, multiline: true, done: saveText }) },
    });
    rows.push(prompt("prompt", "My instructions", state.prompt, "none: the repository's README, CONTRIBUTING.md and AGENTS.md", (text) => void acting.act(Maintainer.setPrompt(id, text))));
    rows.push(prompt("close", "Close PR criteria", state.closePrompt, "none", (text) => void acting.act(Maintainer.setClosePrompt(id, text))));
    const toggle = (key: string, text: string, on: boolean, offered: boolean, set: (on: boolean) => void): Row => ({
      id: `settings/${key}`,
      line: <Text>  <Text color={on ? "green" : "gray"}>{on ? "[x]" : "[ ]"}</Text> {text}{offered ? "" : <Text color="gray"> (not offered now)</Text>}</Text>,
      actions: offered && !acting.busy ? [{ key: " ", label: on ? "turn off" : "turn on", run: () => { set(!on); } }] : [],
    });
    rows.push(toggle("wait", "Wait for CI before merging", state.waitForCi, can({ type: "setWaitForCi", on: !state.waitForCi }), (on) => void acting.act(Maintainer.setWaitForCi(id, on))));
    rows.push(toggle("box", "Run in a container", state.inBox, can({ type: "setInBox", on: !state.inBox }) && (boatOffered || state.inBox), (on) => void acting.act(Maintainer.setInBox(id, on))));
    rows.push(toggle("fixci", "Watch CI and fix", state.fixCi, can({ type: "setFixCi", on: !state.fixCi }), (on) => void acting.act(Maintainer.setFixCi(id, on))));
    rows.push(toggle("outside", "Allow outside code on this computer", state.runsOutsideCode, can({ type: "setRunsOutsideCode", on: !state.runsOutsideCode }), (on) => void acting.act(Maintainer.setRunsOutsideCode(id, on))));
    rows.push(toggle("issues", "Watch issues (bugs only): triages open issues for real bugs, skips ones already handled, and opens fix PRs", state.watchIssues, can({ type: "setWatchIssues", on: !state.watchIssues }), (on) => void acting.act(Maintainer.setWatchIssues(id, on))));
    if (state.watchIssues) rows.push(prompt("issue", "Issue criteria", state.issuePrompt, "none", (text) => void acting.act(Maintainer.setIssuePrompt(id, text))));
    rows.push({
      id: "settings/mode",
      line: <Text>  Pull requests <Text color="cyan">{Words.handlingModeLabels[state.handlingMode]}</Text></Text>,
      enter: { key: "enter", label: "change", run: () => asker.ask({ kind: "Choosing", title: "How pull requests are handled", options: Words.handlingModes.map((mode) => ({ id: mode, label: Words.handlingModeLabels[mode] })), empty: "", pick: (picked) => { const mode = Words.handlingModes.find((each) => each === picked); if (mode && mode !== state.handlingMode) void acting.act(Maintainer.setHandlingMode(id, mode)); } }) },
    });
    rows.push({
      id: "settings/guarded",
      line: <Text>  Guarded files <Text color="cyan">{Words.guardedPolicyLabels[state.guardedPolicy]}</Text></Text>,
      enter: { key: "enter", label: "change", run: () => asker.ask({ kind: "Choosing", title: "Pull requests that touch guarded files", options: Words.guardedPolicies.map((policy) => ({ id: policy, label: Words.guardedPolicyLabels[policy] })), empty: "", pick: (picked) => { const policy = Words.guardedPolicies.find((each) => each === picked); if (policy && policy !== state.guardedPolicy) void acting.act(Maintainer.setGuardedPolicy(id, policy)); } }) },
    });
    rows.push({
      id: "settings/parallel",
      line: <Text>  At once <Text color="cyan">{state.parallel}</Text> <Text color="gray">({ProjectSpec.minParallel}–{ProjectSpec.maxParallel})</Text></Text>,
      actions: [
        ...(state.parallel < ProjectSpec.maxParallel ? [{ key: "+", label: "one more", run: () => void acting.act(Maintainer.setParallel(id, state.parallel + 1)) }] : []),
        ...(state.parallel > ProjectSpec.minParallel ? [{ key: "-", label: "one fewer", run: () => void acting.act(Maintainer.setParallel(id, state.parallel - 1)) }] : []),
      ],
    });
  return rows;
}

function Detail({ entry, height, active, place, leave }: { entry: ProjectEntry; height: number; active: boolean; place: Place; leave: () => void }) {
  const { world } = useSloperator();
  const copy = useCopy();
  const asker = useAsker();
  const acting = useAct();
  const project = useProject(world.project(entry.id));
  const boat = useBoat(world.boat);
  const github = useGitHub(world.github);
  const localGh = useLocalGitHub();
  const githubEntry = useDirectory((directory) => directory.github.find((held) => held.handle === entry.handle));
  const accounts = useDirectory((directory) => directory.accounts);
  const at = useDirectory((directory) => directory.at);
  const log = useDirectory((directory) => directory.logs[entry.id]);
  const matching = useDirectory((directory) => directory.boxes.filter((box) => Boat.belongsToProject(box.id, entry.id)));
  const boxEntry = matching.find((box) => box.id === entry.id) ?? matching[0];
  const box = useBox(world.box(boxEntry?.id ?? entry.id)).state;
  const roster = useRoster(world.roster(project.state?.provider ?? "Claude")).state;
  const [settingsToggled, setSettingsToggled] = useState<boolean>();
  const [expanded, setExpanded] = useState<readonly string[]>([]);
  const pullCell = useCallback((number: string) => world.pull(entry.id, Number(number)), [world, entry.id]);
  const issueCell = useCallback((number: string) => world.issue(entry.id, Number(number)), [world, entry.id]);
  const ciCell = useCallback((branch: string) => world.ci(entry.id, branch), [world, entry.id]);
  const pulls = useStates(`pulls/${entry.id}`, entry.pulls.map((pull) => String(pull.number)), pullCell, PrMachine);
  const issueStates = useStates(`issues/${entry.id}`, (entry.issues ?? []).map((issue) => String(issue.number)), issueCell, IssueMachine);
  const watches = useStates(`ci/${entry.id}`, project.state?.branches ?? [], ciCell, CiMachine);
  if (!project.state || !boat.state) return <Text color="gray">Reading…</Text>;
  const state = project.state;
  const { id } = entry;
  const can = project.can;
  const boxed = BoatSpec.placeFor(boat.state, state.inBox) === "InABox";
  const pullStages = new Map([...pulls].map(([number, pr]) => [Number(number), pr.stage] as const));
  const issueStages = new Map([...issueStates].map(([number, issue]) => [Number(number), issue.stage] as const));
  const tabs = Words.projectTabs(entry, pullStages, issueStages);
  const activeCount = entry.activeCount ?? 0;
  const canUseGh = githubEntry?.via === "OAuth" && localGh.handles.includes(entry.handle) && github.can({ type: "startSignIn" });
  const switchToGh = () => {
    void acting.act(GitHub.takeFromThisMac(entry.handle)).then((done) => {
      if (done !== undefined) {
        void acting.act(Maintainer.wakeHandle(entry.handle));
        void localGh.refresh();
      }
    });
  };
  const open = (url: string) => void acting.act(Engine.opened(url));
  const toggleDetails = (key: string) => { setExpanded(expanded.includes(key) ? expanded.filter((each) => each !== key) : [...expanded, key]); };
  const seen = ProjectSpec.shown(state, at);
  const { tone, label } = Words.shownAs[seen];
  const spendingId = state.account || roster?.active || "";
  const spending = accounts.find((account) => account.id === spendingId)?.label;
  const placement = !boxed
    ? state.inBox ? "on this computer: boat.dev is signed out" : "on this computer"
    : matching.length > 1 ? `${matching.length} boat.dev boxes`
      : !box || box.phase === "NoBox" ? "in a boat.dev box"
        : [boxEntry?.name || "boat.dev box", `${box.size} ${BoatSpec.memoryOf(box.size)} GB`, box.phase.toLowerCase(), lasting(box.upFor), dollars(BoxSpec.costCents(box))].join(" · ");

  const rows: Row[] = [];
  const projectActions: Action[] = [];
  if (state.phase === "Stopped") projectActions.push({ key: "s", label: can({ type: "start" }) ? "start" : "start (choose a model first)", run: () => { if (can({ type: "start" })) void acting.act(Maintainer.start(id)); } });
  if (can({ type: "stop" })) projectActions.push({ key: "S", label: "stop", run: () => void acting.act(Maintainer.stop(id)) });
  if (can({ type: "unfollow" })) {
    projectActions.push({ key: "U", label: "unfollow", run: () => asker.ask({
      kind: "Confirming",
      text: `Unfollow ${id}?`,
      detail: "Its loop stops and its settings, pull requests and log are forgotten here. Nothing changes on GitHub.",
      yes: "unfollow",
      run: () => void acting.act(Maintainer.unfollow(id)).then((done) => { if (done !== undefined) leave(); }),
    }) });
  }
  rows.push({
    id: "project",
    wrap: true,
    line: <Text><Dot tone={tone} /> <Text bold>{id}</Text> <Said tone={tone}>{label}</Said> <Text color="gray">{projectTold(state, at, entry.doing)}{activeCount > 0 ? ` · ${activeCount}/${state.parallel} active` : ""} · as {entry.handle} · {providerNames[state.provider]} · {spending ?? "no account"} · {placement}</Text></Text>,
    actions: projectActions,
  });
  rows.push(...failureRow("project", acting.failed, acting.why));

  const settingsOpen = settingsToggled ?? (state.phase === "Stopped" || state.model === "");
  rows.push({
    id: "settings",
    line: <Text><Text bold>{settingsOpen ? "▾" : "▸"} Settings</Text> <Text color="gray">{[providerNames[state.provider], state.model || "no model", `cycles ${Words.cycleShort[state.cycleScope]}`, Words.handlingModeShort[state.handlingMode], state.waitForCi ? "wait for CI" : "no CI wait", `${state.parallel} ${state.parallel === 1 ? "job" : "jobs"}`, state.watchIssues ? "issues" : ""].filter((part) => part !== "").join(" · ")}</Text></Text>,
    enter: { key: "enter", label: settingsOpen ? "hide settings" : "show settings", run: () => { setSettingsToggled(!settingsOpen); } },
  });
  if (settingsOpen) rows.push(...settingsRows({ id, state, accounts, asker, acting, can, boatOffered: boat.state.offered }));

  if (state.fixCi || state.branches.length > 0) {
    const watchingActive = state.phase !== "Stopped" && state.fixCi;
    const defaultSuggested = Words.suggestsBase(state.branches, entry.base);
    rows.push({
      id: "branches",
      line: <Text bold>Branches <Text color="gray">· CI kept green</Text></Text>,
      actions: [{ key: "b", label: "watch a branch", run: () => asker.ask({
        kind: "Typing",
        label: `Branches to watch, separated by commas${defaultSuggested ? ` (empty for ${entry.base})` : ""}`,
        initial: "",
        done: (typed) => {
          const candidates = Words.branchesToWatch(typed, state.branches, entry.base);
          if (candidates.length > 0) void acting.act(Maintainer.watchBranches(id, candidates));
        },
      }) }],
    });
    for (const branch of state.branches) {
      const watch = watches.get(branch);
      const refusal = entry.branchRefusals?.[branch] ?? "";
      const proposedPull = entry.proposedPulls?.[branch];
      const proposedStage = proposedPull ? pullStages.get(proposedPull.number) : undefined;
      const view = Words.branchView({ watch, status: entry.branchStatus[branch], sha: entry.branchShas[branch] ?? "", refusal, proposedPull, proposedStage, watchingActive });
      const shownTone = view.hasRefusal ? "Bad" : view.tone;
      const actions: Action[] = [];
      if (view.showRetry) actions.push({ key: "r", label: "retry", run: () => void acting.act(Maintainer.retryCi(id, branch)) });
      if (view.runUrl !== "") actions.push({ key: "o", label: "open the CI run", run: () => { open(view.runUrl); } });
      if (watch?.health === "Proposed" && proposedPull) actions.push({ key: "f", label: `open fix #${proposedPull.number}`, run: () => { open(proposedPull.url); } });
      if (view.oauthRefusal && canUseGh) actions.push({ key: "g", label: "use gh CLI", run: switchToGh });
      if (Words.orgPolicyLink(refusal) !== "") actions.push({ key: "p", label: "open the organization's OAuth policy", run: () => { open(Words.orgPolicyLink(refusal)); } });
      actions.push({ key: "x", label: `stop watching ${branch}`, run: () => void acting.act(Maintainer.unwatchBranch(id, branch)) });
      rows.push({
        id: `branch/${branch}`,
        wrap: view.hasRefusal,
        line: <Text>  <Dot tone={shownTone} /> {branch} <Said tone={shownTone}>{view.hasRefusal ? "blocked by refusal" : view.label}</Said><Text color="gray">{view.tip !== view.label && !view.hasRefusal ? ` · ${view.tip}` : ""}{watch?.health === "Proposed" && proposedPull ? ` · fix in #${proposedPull.number}${view.proposedStageMeta ? ` (${view.proposedStageMeta.label})` : ""}` : ""}{view.shortSha !== "" ? ` · ${view.shortSha}` : ""}{watch && watch.attempts > 0 ? ` · ${watch.attempts}/${CiSpec.maxAttempts} tries` : ""}</Text>{view.hasRefusal ? <Text color="red">{`\n    ${refusal}`}</Text> : null}</Text>,
        actions,
      });
    }
  }

  const counts: Record<Tab, string> = {
    InProgress: `${tabs.inProgress.length}${tabs.needsYou > 0 ? ` · ${tabs.needsYou} needs you` : ""}`,
    Merged: String(tabs.merged.length),
    ClosedPulls: String(tabs.closed.length),
    Issues: `${tabs.issues.length}${tabs.issuesNeedYou > 0 ? ` · ${tabs.issuesNeedYou} needs you` : ""}`,
    Logs: seen === "ShownWorking" ? "●" : "",
  };
  rows.push({
    id: "tabs",
    heading: true,
    line: <Text>{tabOrder.map((tab) => <Text key={tab} bold inverse={place.tab === tab}> {tabNames[tab]}{counts[tab] === "" ? "" : ` ${counts[tab]}`} </Text>)}</Text>,
  });
  const pullRow = (pull: PullEntry) => {
    const pr = pulls.get(String(pull.number));
    if (!pr) return;
    const view = Words.pullView(pull, pr, state, boxed);
    const stage = pullStageMeta[pr.stage];
    const key = `pull/${pull.number}`;
    const opened = expanded.includes(key);
    const actions: Action[] = [{ key: "o", label: "open on GitHub", run: () => { open(pull.url); } }];
    if (view.canRetry) actions.push({ key: "r", label: view.retryLabel.toLowerCase(), run: () => void acting.act(Maintainer.retry(id, pull.number)) });
    if (view.canClose) actions.push({ key: "c", label: "close the pull request", run: () => asker.ask({ kind: "Confirming", text: `Close #${pull.number} ${pull.title}?`, detail: "Sloperator closes it on GitHub.", yes: "close it", run: () => void acting.act(Maintainer.closePr(id, pull.number)) }) });
    if (view.oauthRefusal && canUseGh) actions.push({ key: "g", label: "use gh CLI", run: switchToGh });
    if (Words.orgPolicyLink(view.refusalWhy) !== "") actions.push({ key: "p", label: "open the organization's OAuth policy", run: () => { open(Words.orgPolicyLink(view.refusalWhy)); } });
    rows.push({
      id: key,
      line: <Text>  <Dot tone={stage.tone} /> <Said tone={stage.tone}>{stage.label}</Said> #{pull.number} {pull.title}{!view.done ? <Text> <Said tone={Words.checks[pr.ci].tone}>{Words.checks[pr.ci].label}</Said></Text> : null}{pr.attempts > 0 ? <Text color="gray"> · {pr.attempts}/{PrSpec.maxAttempts} fixes</Text> : null}{pr.stage === "Approved" && pr.changesRequested ? <Text color="yellow"> · changes requested on GitHub</Text> : null}{view.autoRetryScheduled ? <Text color="gray"> · tries again by itself</Text> : null}{view.meta !== "" ? <Text color="gray"> · {view.meta.split("\n")[0]}</Text> : null}</Text>,
      ...(view.hasDetails ? { enter: { key: "enter", label: opened ? "hide details" : "details", run: () => { toggleDetails(key); } } } : {}),
      actions,
    });
    if (opened && view.hasDetails) {
      if (view.guardedBlocked) rows.push({ id: `${key}/blocked`, wrap: true, line: <Text color="yellow">      Touches guarded files: change the guarded-files setting to let Sloperator fix and merge it.</Text> });
      rows.push({ id: `${key}/branch`, line: <Text color="gray">      Branch {pull.branch}{view.closedNote !== "" ? ` · ${view.closedNote}` : ""}{view.handedReason !== "" ? ` · ${view.handedReason}` : ""}</Text> });
      if (pull.guardedFiles.length > 0) rows.push({ id: `${key}/guarded`, wrap: true, line: <Text color="gray">      Guarded files: {pull.guardedFiles.join(", ")}</Text> });
      if (pull.said !== "") rows.push({ id: `${key}/said`, wrap: true, line: <Text>      Review: {pull.said}</Text> });
      if (pull.refusal !== "") rows.push({ id: `${key}/refusal`, wrap: true, line: <Text color="red">      Refused: {pull.refusal}</Text> });
    }
  };
  const empty: Record<Tab, string> = { InProgress: "No pull requests in progress.", Merged: "Nothing merged yet.", ClosedPulls: "Nothing closed.", Issues: state.watchIssues ? "No issues to work on." : "Issues are not watched: turn on Watch issues in the settings.", Logs: "Nothing yet" };
  if (place.tab === "InProgress" || place.tab === "Merged" || place.tab === "ClosedPulls") {
    const list = place.tab === "InProgress" ? tabs.inProgress : place.tab === "Merged" ? tabs.merged : tabs.closed;
    if (list.length === 0) rows.push({ id: "pulls/none", line: <Text color="gray">  {empty[place.tab]}</Text> });
    for (const pull of list) pullRow(pull);
  } else if (place.tab === "Issues") {
    if (tabs.issues.length === 0) rows.push({ id: "issues/none", line: <Text color="gray">  {empty.Issues}</Text> });
    for (const issue of tabs.issues) {
      const issueState = issueStates.get(String(issue.number));
      if (!issueState) continue;
      const view = Words.issueView(issue, issueState);
      const key = `issue/${issue.number}`;
      const opened = expanded.includes(key);
      const actions: Action[] = [{ key: "o", label: "open on GitHub", run: () => { open(issue.url); } }];
      if (view.pullNumber > 0) actions.push({ key: "f", label: `open fix #${view.pullNumber}`, run: () => { open(`https://github.com/${id}/pull/${view.pullNumber}`); } });
      if (view.canRetry) actions.push({ key: "r", label: "retry", run: () => void acting.act(Maintainer.retryIssue(id, issue.number)) });
      rows.push({
        id: key,
        line: <Text>  <Dot tone={view.tone} /> <Said tone={view.tone}>{view.label}</Said> #{issue.number} {issue.title}{view.pullNumber > 0 ? <Text color="cyan"> · PR #{view.pullNumber}</Text> : null}{issueState.attempts > 0 ? <Text color="gray"> · {issueState.attempts}/{IssueSpec.maxAttempts} fixes</Text> : null}{issue.said === "" && view.tip !== view.label ? <Text color="gray"> · {view.tip.replace(`${view.label} · `, "")}</Text> : null}{view.meta !== "" ? <Text color="gray"> · {view.meta.split("\n")[0]}</Text> : null}</Text>,
        ...(issue.said !== "" ? { enter: { key: "enter", label: opened ? "hide details" : "details", run: () => { toggleDetails(key); } } } : {}),
        actions,
      });
      if (opened && issue.said !== "") rows.push({ id: `${key}/said`, wrap: true, line: <Text>      {view.tip}: {issue.said}</Text> });
    }
  } else {
    const lines = log ?? [];
    const room = Math.max(3, height - rows.length - 4);
    rows.push({
      id: "log",
      line: <Text color="gray">  {lines.length === 0 ? "Nothing yet" : Words.counted(lines.length, "line")}</Text>,
      ...(lines.length === 0 ? {} : {
        enter: { key: "enter", label: "read it all", run: () => asker.ask({ kind: "Reading", title: `Log of ${id}`, text: logText(lines) }) },
        actions: [{ key: "y", label: "copy", run: () => { copy(logText(lines), `${lines.length} lines of the log of ${id}`); } }],
      }),
    });
    for (const [index, line] of lines.slice(-room).entries()) {
      rows.push({ id: `log/${lines.length - room + index}`, line: <Text color={line.tone === "Good" ? "green" : line.tone === "Bad" ? "red" : undefined}><Text color="gray">{logText([line]).split(" ")[0]} </Text>{line.text.split("\n")[0]}{line.text.includes("\n") ? " …" : ""}</Text> });
    }
  }
  const keys: Action[] = [
    { key: "tab", label: tabNames[nextTab(place.tab)], run: place.flip },
    { key: "shift-tab", label: tabNames[previousTab(place.tab)], run: place.flipBack },
  ];
  return <Rows rows={rows} height={height} active={active} keys={keys} />;
}

export function MaintainerArea({ height, active, place, leave }: { height: number; active: boolean; place: Place; leave: () => void }) {
  const entry = useDirectory((directory) => directory.projects.find((each) => each.id === place.project));
  if (place.project !== "" && entry) return <Detail key={entry.id} entry={entry} height={height} active={active} place={place} leave={leave} />;
  return <ProjectList height={height} active={active} place={place} />;
}
