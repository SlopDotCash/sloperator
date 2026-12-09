// spec/app/maintainer/index.md, "Story: Follow a repository I maintain"; spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/maintainer/pr.md, "Story: Review, fix, finish and merge"; spec/app/maintainer/ci.md, "Story: Keep CI green on the branches I chose"; spec/tui/index.md, "An open project shows its pull requests or its log, and finished pull requests only when asked"
import { Exit } from "effect";
import { Text } from "ink";
import { useCallback, useState } from "react";
import { Accounts, Boat, BoatSpec, BoxSpec, CiMachine, CiSpec, Engine, GitHub, Maintainer, PrMachine, PrSpec, type ProjectEntry, ProjectMachine, ProjectSpec, type Provider, type Repository, Words, dollars, failureOf, lasting, projectTold, providerNames, useAct, useBoat, useBox, useDirectory, useGitHub, useLocalGitHub, useProject, useRoster, useSloperator } from "@repo/app";
import type { Tab } from "../../gen/tui.ts";
import { useAsker } from "./asking.ts";
import { logText } from "./clipboard.ts";
import { useCopy } from "./pins.ts";
import { failureRow, failureText } from "./failure.tsx";
import { Dot, Rows, Said } from "./kit.tsx";
import { type Action, type Row } from "./rows.ts";
import { useStates } from "./states.ts";

export interface Place {
  readonly project: string;
  readonly tab: Tab;
  readonly finished: boolean;
  pick(this: void, project: string): void;
  flip(this: void): void;
  showFinished(this: void, on: boolean): void;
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
  const states = useStates("projects", projects.map((entry) => entry.id), projectCell, ProjectMachine);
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
    rows.push({
      id: `project/${entry.id}`,
      line: <Text><Dot tone={tone} /> <Text bold>{entry.id}</Text> <Said tone={tone}>{label}</Said> <Text color="gray">{projectTold(state, at, entry.doing)}</Text></Text>,
      enter: { key: "enter", label: "open", run: () => { place.pick(entry.id); } },
    });
  }
  return <Rows rows={rows} height={height} active={active} keys={[{ key: "f", label: "follow a repository", run: offer }]} />;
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
  const [expanded, setExpanded] = useState<readonly number[]>([]);
  const pullCell = useCallback((number: string) => world.pull(entry.id, Number(number)), [world, entry.id]);
  const ciCell = useCallback((branch: string) => world.ci(entry.id, branch), [world, entry.id]);
  const pulls = useStates(`pulls/${entry.id}`, entry.pulls.map((pull) => String(pull.number)), pullCell, PrMachine);
  const watches = useStates(`ci/${entry.id}`, project.state?.branches ?? [], ciCell, CiMachine);
  if (!project.state || !boat.state) return <Text color="gray">Reading…</Text>;
  const state = project.state;
  const { id } = entry;
  const can = project.can;
  const boxed = BoatSpec.placeFor(boat.state, state.inBox) === "InABox";
  const stageOf = (number: number) => pulls.get(String(number))?.stage;
  let activeCount = 0;
  for (const pull of pulls.values()) if (Words.isWorkingStage(pull.stage)) activeCount += 1;
  const canUseGh = githubEntry?.via === "OAuth" && localGh.handles.includes(entry.handle) && github.can({ type: "startSignIn" });
  const switchToGh = () => {
    void acting.act(GitHub.takeFromThisMac(entry.handle)).then((done) => {
      if (done !== undefined) {
        void acting.act(Maintainer.wakeHandle(entry.handle));
        void localGh.refresh();
      }
    });
  };
  const seen = ProjectSpec.shown(state, at);
  const { tone, label } = Words.shownAs[seen];
  const spendingId = state.account || roster?.active || "";
  const spending = accounts.find((account) => account.id === spendingId)?.label;
  const placement = !boxed
    ? state.inBox ? "on this machine: boat.dev is signed out" : "on this machine"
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
    line: <Text><Dot tone={tone} /> <Text bold>{id}</Text> <Said tone={tone}>{label}</Said> <Text color="gray">{projectTold(state, at, entry.doing)}{activeCount > 0 || seen === "ShownWorking" ? ` · ${activeCount}/${state.parallel} active` : ""} · as {entry.handle} · {providerNames[state.provider]} · {spending ?? "no account"} · {placement}</Text></Text>,
    actions: projectActions,
  });
  rows.push(...failureRow("project", acting.failed, acting.why));

  const settingsOpen = settingsToggled ?? (state.phase === "Stopped" || state.model === "");
  rows.push({
    id: "settings",
    line: <Text><Text bold>{settingsOpen ? "▾" : "▸"} Settings</Text> <Text color="gray">{[providerNames[state.provider], state.model || "no model", Words.handlingModeShort[state.handlingMode], state.waitForCi ? "wait for CI" : "no CI wait", `${state.parallel} ${state.parallel === 1 ? "job" : "jobs"}`].join(" · ")}</Text></Text>,
    enter: { key: "enter", label: settingsOpen ? "hide settings" : "show settings", run: () => { setSettingsToggled(!settingsOpen); } },
  });
  if (settingsOpen) {
    const signedProviders = Accounts.providers.filter((each) => each === state.provider || accounts.some((account) => account.provider === each));
    const offeredProviders = signedProviders.length > 0 ? signedProviders : Accounts.providers;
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
    const providerAccounts = accounts.filter((account) => account.provider === state.provider);
    const removedAccount = state.account !== "" && !providerAccounts.some((account) => account.id === state.account);
    rows.push({
      id: "settings/agent",
      line: <Text>  Agent <Text color="cyan">{providerNames[state.provider]}</Text> · {state.account === "" ? "whichever account is active" : removedAccount ? <Text color="red">a removed account: choose another</Text> : providerAccounts.find((account) => account.id === state.account)?.label} · {state.model === "" ? <Text color="yellow">choose a model</Text> : state.model}</Text>,
      actions: [
        { key: "p", label: "subscription", run: () => asker.ask({ kind: "Choosing", title: "Subscription", options: offeredProviders.map((each) => ({ id: each, label: providerNames[each] })), empty: "No subscriptions", pick: (picked) => { const provider = Accounts.providers.find((each) => each === picked); if (provider && provider !== state.provider) save(provider, "", Words.models[provider][0] ?? ""); } }) },
        { key: "a", label: "account", run: () => asker.ask({ kind: "Choosing", title: "Account", options: [{ id: "", label: "Whichever is active" }, ...providerAccounts.map((account) => ({ id: account.id, label: account.label }))], empty: "No accounts", pick: (account) => { if (state.model !== "") save(state.provider, account, state.model); else chooseModel(state.provider, account); } }) },
        { key: "m", label: "model", run: () => chooseModel(state.provider, state.account) },
      ],
    });
    const firstLine = state.prompt.split("\n")[0] ?? "";
    rows.push({
      id: "settings/prompt",
      line: <Text>  Instructions <Text color="gray">{state.prompt === "" ? "none: the repository's README, CONTRIBUTING.md and AGENTS.md" : `${firstLine}${state.prompt.includes("\n") ? " …" : ""}`}</Text></Text>,
      enter: { key: "enter", label: "edit the instructions", run: () => asker.ask({ kind: "Typing", label: `Instructions for ${id} (they come last and win)`, initial: state.prompt, multiline: true, done: (text) => void acting.act(Maintainer.setPrompt(id, text)) }) },
    });
    const toggle = (key: string, text: string, on: boolean, offered: boolean, set: (on: boolean) => void): Row => ({
      id: `settings/${key}`,
      line: <Text>  <Text color={on ? "green" : "gray"}>{on ? "[x]" : "[ ]"}</Text> {text}{offered ? "" : <Text color="gray"> (not offered now)</Text>}</Text>,
      ...(offered && !acting.busy ? { enter: { key: "enter", label: on ? "turn off" : "turn on", run: () => { set(!on); } } } : {}),
    });
    rows.push(toggle("wait", "Wait for CI before merging", state.waitForCi, can({ type: "setWaitForCi", on: !state.waitForCi }), (on) => void acting.act(Maintainer.setWaitForCi(id, on))));
    rows.push(toggle("box", "Run in a container", state.inBox, can({ type: "setInBox", on: !state.inBox }) && (boat.state.offered || state.inBox), (on) => void acting.act(Maintainer.setInBox(id, on))));
    rows.push(toggle("fixci", "Watch CI and fix", state.fixCi, can({ type: "setFixCi", on: !state.fixCi }), (on) => void acting.act(Maintainer.setFixCi(id, on))));
    rows.push(toggle("outside", "Allow outside code on this machine", state.runsOutsideCode, can({ type: "setRunsOutsideCode", on: !state.runsOutsideCode }), (on) => void acting.act(Maintainer.setRunsOutsideCode(id, on))));
    rows.push({
      id: "settings/mode",
      line: <Text>  Pull requests <Text color="cyan">{Words.handlingModeLabels[state.handlingMode]}</Text></Text>,
      enter: { key: "enter", label: "change", run: () => asker.ask({ kind: "Choosing", title: "How pull requests are handled", options: Words.handlingModes.map((mode) => ({ id: mode, label: Words.handlingModeLabels[mode] })), empty: "", pick: (picked) => { const mode = Words.handlingModes.find((each) => each === picked); if (mode) void acting.act(Maintainer.setHandlingMode(id, mode)); } }) },
    });
    rows.push({
      id: "settings/guarded",
      line: <Text>  Guarded files <Text color="cyan">{Words.guardedPolicyLabels[state.guardedPolicy]}</Text></Text>,
      enter: { key: "enter", label: "change", run: () => asker.ask({ kind: "Choosing", title: "Pull requests that touch guarded files", options: Words.guardedPolicies.map((policy) => ({ id: policy, label: Words.guardedPolicyLabels[policy] })), empty: "", pick: (picked) => { const policy = Words.guardedPolicies.find((each) => each === picked); if (policy) void acting.act(Maintainer.setGuardedPolicy(id, policy)); } }) },
    });
    rows.push({
      id: "settings/parallel",
      line: <Text>  At once <Text color="cyan">{state.parallel}</Text> <Text color="gray">({ProjectSpec.minParallel}–{ProjectSpec.maxParallel})</Text></Text>,
      actions: [
        ...(state.parallel < ProjectSpec.maxParallel ? [{ key: "+", label: "one more", run: () => void acting.act(Maintainer.setParallel(id, state.parallel + 1)) }] : []),
        ...(state.parallel > ProjectSpec.minParallel ? [{ key: "-", label: "one fewer", run: () => void acting.act(Maintainer.setParallel(id, state.parallel - 1)) }] : []),
      ],
    });
  }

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
      const status = entry.branchStatus[branch];
      const refusal = entry.branchRefusals?.[branch] ?? "";
      const proposedPull = entry.proposedPulls?.[branch];
      const proposedStage = proposedPull ? stageOf(proposedPull.number) : undefined;
      const view = Words.branchView({ watch, status, sha: entry.branchShas[branch] ?? "", refusal, proposedPull, proposedStage, watchingActive });
      const shownTone = view.hasRefusal ? "Bad" : view.tone;
      const actions: Action[] = [];
      if (view.showRetry) actions.push({ key: "r", label: "retry", run: () => void acting.act(Maintainer.retryCi(id, branch)) });
      if (view.runUrl !== "") actions.push({ key: "o", label: "open the CI run", run: () => void acting.act(Engine.opened(view.runUrl)) });
      if (watch?.health === "Proposed" && proposedPull) actions.push({ key: "f", label: `open fix #${proposedPull.number}`, run: () => void acting.act(Engine.opened(proposedPull.url)) });
      if (view.oauthRefusal && canUseGh) actions.push({ key: "g", label: "use gh CLI", run: switchToGh });
      if (Words.orgPolicyLink(refusal) !== "") actions.push({ key: "p", label: "open the organization's OAuth policy", run: () => void acting.act(Engine.opened(Words.orgPolicyLink(refusal))) });
      actions.push({ key: "x", label: `stop watching ${branch}`, run: () => void acting.act(Maintainer.unwatchBranch(id, branch)) });
      rows.push({
        id: `branch/${branch}`,
        wrap: view.hasRefusal,
        line: <Text>  <Dot tone={shownTone} /> {branch} <Said tone={shownTone}>{view.hasRefusal ? "blocked by refusal" : view.label}</Said><Text color="gray">{view.isNotFound ? " · not found on GitHub: check its spelling" : ""}{watch?.health === "Proposed" && proposedPull ? ` · fix in #${proposedPull.number}${view.proposedStageMeta ? ` (${view.proposedStageMeta.label})` : ""}` : ""}{view.shortSha !== "" ? ` · ${view.shortSha}` : ""}{watch && watch.attempts > 0 ? ` · ${watch.attempts}/${CiSpec.maxAttempts} tries` : ""}</Text>{refusal !== "" ? <Text color="red">{`\n    ${refusal}`}</Text> : null}</Text>,
        actions,
      });
    }
  }

  const allPulls = entry.pulls
    .filter((pull) => { const stage = stageOf(pull.number); return stage !== undefined && stage !== "Unseen"; })
    .toSorted((one, other) => Words.stageRank(stageOf(one.number)) - Words.stageRank(stageOf(other.number)) || one.number - other.number);
  const finishedCount = allPulls.filter((pull) => Words.isFinishedStage(stageOf(pull.number))).length;
  const activePulls = allPulls.filter((pull) => !Words.isFinishedStage(stageOf(pull.number)));
  const needsYou = activePulls.filter((pull) => stageOf(pull.number) === "NeedsPerson").length;
  const tabActions: Action[] = [{ key: "tab", label: place.tab === "PullRequests" ? "show the log" : "show the pull requests", run: place.flip }];
  if (place.tab === "PullRequests" && finishedCount > 0) tabActions.push({ key: "F", label: place.finished ? `hide finished (${finishedCount})` : `show finished (${finishedCount})`, run: () => { place.showFinished(!place.finished); } });
  rows.push({
    id: "tabs",
    line: <Text><Text bold inverse={place.tab === "PullRequests"}> Pull requests{needsYou > 0 ? ` · ${needsYou} needs you` : ""} </Text> <Text bold inverse={place.tab === "Logs"}> Log{seen === "ShownWorking" ? " ●" : ""} </Text></Text>,
    heading: true,
  });
  if (place.tab === "PullRequests") {
    const displayed = place.finished ? allPulls : activePulls;
    if (allPulls.length === 0) rows.push({ id: "pulls/none", line: <Text color="gray">  No open pull requests seen yet.</Text> });
    else if (displayed.length === 0) rows.push({ id: "pulls/finished", line: <Text color="gray">  All {finishedCount} {finishedCount === 1 ? "pull request" : "pull requests"} finished: F shows them.</Text> });
    for (const pull of displayed) {
      const pr = pulls.get(String(pull.number));
      if (!pr) continue;
      const view = Words.pullView(pull, pr, state, boxed);
      const open = expanded.includes(pull.number);
      const actions: Action[] = [{ key: "o", label: "open on GitHub", run: () => void acting.act(Engine.opened(pull.url)) }];
      if (view.canRetry) actions.push({ key: "r", label: view.retryLabel.toLowerCase(), run: () => void acting.act(Maintainer.retry(id, pull.number)) });
      if (view.oauthRefusal && canUseGh) actions.push({ key: "g", label: "use gh CLI", run: switchToGh });
      if (Words.orgPolicyLink(view.refusalWhy) !== "") actions.push({ key: "p", label: "open the organization's OAuth policy", run: () => void acting.act(Engine.opened(Words.orgPolicyLink(view.refusalWhy))) });
      rows.push({
        id: `pull/${pull.number}`,
        line: <Text>  <Dot tone={view.chipTone} /> <Said tone={view.chipTone}>{view.label}</Said> #{pull.number} {pull.title}{!view.done ? <Text> <Said tone={Words.checks[pr.ci].tone}>{Words.checks[pr.ci].label}</Said></Text> : null}{pr.attempts > 0 ? <Text color="gray"> · {pr.attempts}/{PrSpec.maxAttempts} fixes</Text> : null}{pr.stage === "Approved" && pr.changesRequested ? <Text color="yellow"> · changes requested on GitHub</Text> : null}{view.autoRetryScheduled ? <Text color="gray"> · tries again by itself</Text> : null}{view.meta !== "" ? <Text color="gray"> · {view.meta.split("\n")[0]}</Text> : null}</Text>,
        ...(view.hasDetails ? { enter: { key: "enter", label: open ? "hide details" : "details", run: () => { setExpanded(open ? expanded.filter((number) => number !== pull.number) : [...expanded, pull.number]); } } } : {}),
        actions,
      });
      if (open && view.hasDetails) {
        if (view.guardedBlocked) rows.push({ id: `pull/${pull.number}/blocked`, wrap: true, line: <Text color="yellow">      Touches guarded files: change the guarded-files setting to let Sloperator fix and merge it.</Text> });
        if (pull.guardedFiles.length > 0) rows.push({ id: `pull/${pull.number}/guarded`, wrap: true, line: <Text color="gray">      Guarded files: {pull.guardedFiles.join(", ")}</Text> });
        if (pull.said !== "") rows.push({ id: `pull/${pull.number}/said`, wrap: true, line: <Text>      Review: {pull.said}</Text> });
        if (pull.refusal !== "") rows.push({ id: `pull/${pull.number}/refusal`, wrap: true, line: <Text color="red">      Refused: {pull.refusal}</Text> });
      }
    }
  } else {
    const lines = log ?? [];
    const room = Math.max(3, height - rows.length - 4);
    rows.push({
      id: "log",
      line: <Text color="gray">  {lines.length === 0 ? "Nothing yet" : `${lines.length} lines`}</Text>,
      ...(lines.length === 0 ? {} : {
        enter: { key: "enter", label: "read it all", run: () => asker.ask({ kind: "Reading", title: `Log of ${id}`, text: logText(lines) }) },
        actions: [{ key: "y", label: "copy", run: () => { copy(logText(lines), `${lines.length} lines of the log of ${id}`); } }],
      }),
    });
    for (const [index, line] of lines.slice(-room).entries()) {
      rows.push({ id: `log/${lines.length - room + index}`, line: <Text color={line.tone === "Good" ? "green" : line.tone === "Bad" ? "red" : undefined}><Text color="gray">{logText([line]).split(" ")[0]} </Text>{line.text.split("\n")[0]}{line.text.includes("\n") ? " …" : ""}</Text> });
    }
  }
  return <Rows rows={rows} height={height} active={active} keys={tabActions} />;
}

export function MaintainerArea({ height, active, place, leave }: { height: number; active: boolean; place: Place; leave: () => void }) {
  const entry = useDirectory((directory) => directory.projects.find((each) => each.id === place.project));
  if (place.project !== "" && entry) return <Detail key={entry.id} entry={entry} height={height} active={active} place={place} leave={leave} />;
  return <ProjectList height={height} active={active} place={place} />;
}
