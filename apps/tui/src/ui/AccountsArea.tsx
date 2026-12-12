// spec/app/accounts/index.md, "Story: See what is left on each account"; spec/app/accounts/index.md, "Story: Stay signed in"; spec/app/accounts/roster.md, "Story: Switch the active account"; spec/app/accounts/roster.md, "Story: Keep working when an account runs out"; spec/app/github/index.md, "Story: Add a GitHub account"; spec/app/github/index.md, "Story: Switch the active GitHub account"; spec/app/boat/index.md, "Story: Connect boat.dev"; spec/app/boat/index.md, "Story: Give each job a machine that fits it"; spec/app/boat/box.md, "Story: Run a job off my Mac"
import { Text } from "ink";
import { useCallback, useState } from "react";
import { type AccountEntry, AccountMachine, AccountSpec, Accounts, Boat, BoxMachine, BoxSpec, BoatSpec, type CliTools, Engine, GitHub, RosterSpec, Words, dayOf, dollars, lasting, longNamed, providerNames, resetting, useAct, useBoat, useCliTools, useDirectory, useGitHub, useLocalAccounts, useLocalGitHub, useRoster, useSloperator, useVendorSignIn } from "@repo/app";
import { useAsker } from "./asking.ts";
import { failureRow } from "./failure.tsx";
import { Dot, Rows, Said } from "./kit.tsx";
import { type Action, type Row, meter, meterTone } from "./rows.ts";
import { logText } from "./clipboard.ts";
import { useStates } from "./states.ts";

type Cli = Engine.Cli;

function cliRow(program: Cli, tools: CliTools, emphasized: boolean, refresh?: () => Promise<readonly string[]>): Row {
  const entry = tools.state[program];
  const installed = entry.cli.path !== "";
  const actions: Action[] = [];
  const check = () => { void tools.check(program).then(() => refresh?.()); };
  let line;
  if (entry.phase === "installing") {
    line = <Text><Said tone="Live">◌</Said> {program} installing… <Text color="gray">{entry.line}</Text></Text>;
    actions.push({ key: "x", label: `cancel installing ${program}`, run: () => { tools.cancel(program); } });
  } else if (!entry.checked || entry.phase === "checking") {
    line = <Text><Said tone="Idle">◌</Said> {program} checking…</Text>;
  } else if (installed) {
    line = <Text><Dot tone="Ok" /> {program} <Text color="green">installed</Text></Text>;
    actions.push({ key: "c", label: `check ${program} again`, run: check });
  } else {
    const failed = entry.phase === "failed";
    const opened = entry.phase === "installed" && entry.output !== "";
    const missing = program === "git" ? "needed for repository work" : "needed for this";
    line = <Text><Dot tone={failed ? "Bad" : "Warn"} /> {program} <Text color={failed ? "red" : emphasized || opened ? "yellow" : "gray"}>{failed ? entry.error || "install failed" : opened ? `Installer opened: ${entry.output.split("\n")[0] ?? ""} Finish it, then c checks again` : emphasized ? missing : "not installed"}</Text></Text>;
    actions.push({ key: "i", label: failed ? `retry install ${program}` : `install ${program}`, run: () => { void tools.install(program).then((result) => { if (result.ok) void refresh?.(); }); } });
    actions.push({ key: "c", label: "check again", run: check });
  }
  return { id: `cli/${program}`, line, actions, wrap: !installed && (entry.phase === "failed" || entry.output !== "") };
}

function standingOf(state: AccountSpec.Account, active: boolean) {
  return Words.accountStanding(state, active);
}

export function AccountsArea({ height, active }: { height: number; active: boolean }) {
  const { world, engine } = useSloperator();
  const asker = useAsker();
  const tools = useCliTools();
  const localGh = useLocalGitHub();
  const localAccounts = useLocalAccounts();
  const vendorSignIn = useVendorSignIn();
  const acting = useAct();
  const signing = useAct();
  const boatActing = useAct();
  const boatSigning = useAct();
  const [needsCli, setNeedsCli] = useState<readonly Cli[]>([]);
  const github = useGitHub(world.github);
  const boat = useBoat(world.boat);
  const rosters = {
    Claude: useRoster(world.roster("Claude")),
    ChatGPT: useRoster(world.roster("ChatGPT")),
    Grok: useRoster(world.roster("Grok")),
    Antigravity: useRoster(world.roster("Antigravity")),
  };
  const accounts = useDirectory((directory) => directory.accounts);
  const githubEntries = useDirectory((directory) => directory.github);
  const githubPairing = useDirectory((directory) => directory.pairing.github);
  const vendorPairing = useDirectory((directory) => directory.pairing.vendor);
  const boatPairing = useDirectory((directory) => directory.pairing.boat);
  const signingId = useDirectory((directory) => directory.signing);
  const boatEntry = useDirectory((directory) => directory.boat);
  const boxes = useDirectory((directory) => directory.boxes);
  const at = useDirectory((directory) => directory.at);
  const accountLog = useDirectory((directory) => directory.logs.accounts);
  const accountCell = useCallback((id: string) => world.account(id), [world]);
  const boxCell = useCallback((id: string) => world.box(id), [world]);
  const accountStates = useStates("accounts", accounts.map((entry) => entry.id), accountCell, AccountMachine);
  const boxStates = useStates("boxes", boxes.map((entry) => entry.id), boxCell, BoxMachine);
  if (!github.state || !boat.state) return <Text color="gray">Reading…</Text>;
  const gh = github.state;
  const link = boat.state;
  const need = (program: Cli, on: boolean) => { setNeedsCli((now) => (on ? [...now.filter((each) => each !== program), program] : now.filter((each) => each !== program))); };

  const rows: Row[] = [];
  const canStartSignIn = !acting.busy && !signing.busy && !gh.signingIn && github.can({ type: "startSignIn" });
  const availableGh = localGh.handles;
  const importFromGh = async (handle: string) => {
    signing.clear();
    const done = await signing.act(GitHub.takeFromThisMac(handle));
    if (done !== undefined) void localGh.refresh();
  };
  const startOAuth = () => {
    signing.clear();
    void signing.act(GitHub.signIn());
  };
  const githubActions: Action[] = [];
  if (canStartSignIn && availableGh.length > 0) {
    githubActions.push({
      key: "u",
      label: availableGh.length === 1 ? `use ${availableGh[0]} from gh` : "use an account from gh",
      run: () => {
        if (availableGh.length === 1) return void importFromGh(availableGh[0]);
        asker.ask({ kind: "Choosing", title: "Use a GitHub account from gh", options: availableGh.map((handle) => ({ id: handle, label: handle })), empty: "No gh accounts", pick: (handle) => void importFromGh(handle) });
      },
    });
  }
  if (canStartSignIn) githubActions.push({ key: "s", label: "sign in with GitHub", run: startOAuth });
  if (tools.state.gh.phase !== "installing") githubActions.push({ key: "c", label: localGh.checking ? "checking gh…" : "check gh", run: () => { void tools.check("gh").then(localGh.refresh); } });
  rows.push({ id: "github", heading: false, line: <Text bold>GitHub <Text color="gray">{githubEntries.length === 0 ? "· no account yet" : `· ${githubEntries.length} ${githubEntries.length === 1 ? "account" : "accounts"}`}</Text></Text>, actions: githubActions });
  if (canStartSignIn && !localGh.checking && tools.state.gh.checked && tools.state.gh.phase !== "installing") {
    const useGh = availableGh.length > 0 || !githubEntries.some((entry) => entry.via === "Cli" && !gh.lapsed.includes(entry.handle));
    if (useGh) {
      const command = tools.state.gh.cli.path.endsWith("/.local/bin/gh") ? "~/.local/bin/gh" : "gh";
      const hint = availableGh.length > 0
        ? "Press u to use your GitHub account from gh."
        : tools.state.gh.cli.path === ""
          ? "Select gh below and press i to install it."
          : `Run ${command} auth login in another terminal, then press c on GitHub.`;
      rows.push({ id: "github/hint", wrap: true, line: <Text>  {hint} <Text color="gray">Press s for browser sign-in.</Text></Text> });
    }
  }
  for (const program of Engine.githubClis) rows.push(cliRow(program, tools, program === "git", program === "gh" ? localGh.refresh : undefined));
  if (gh.signingIn || signing.busy) {
    const cancel = () => {
      if (github.can({ type: "abandonSignIn" })) void acting.act(GitHub.abandonSignIn());
      else signing.cancel();
    };
    rows.push({
      id: "github/signing",
      wrap: true,
      line: <Text><Said tone="Live">◌</Said> {githubPairing.url !== "" ? <>Finish the GitHub sign-in in your browser: <Text color="cyan">{githubPairing.url}</Text>{githubPairing.code !== "" ? <> · code <Text bold>{githubPairing.code}</Text></> : null}</> : "Checking your GitHub sign-in…"}</Text>,
      actions: [
        ...(githubPairing.url !== "" ? [{ key: "o", label: "open the browser again", run: () => { engine.runFork(Engine.opened(githubPairing.url)); } }] : []),
        { key: "x", label: "cancel the sign-in", run: cancel },
      ],
    });
  }
  rows.push(...failureRow("github", signing.failed || acting.failed, signing.failed ? signing.why : acting.why));
  for (const { handle, name, via } of githubEntries) {
    const lapsed = gh.lapsed.includes(handle);
    const isActive = handle === gh.active;
    const tone = lapsed ? "Bad" : isActive ? "Ok" : "Idle";
    const label = lapsed ? "Sign-in lapsed" : isActive ? "Active" : "Ready";
    const ghAvailable = localGh.handles.includes(handle);
    const actions: Action[] = [];
    if (github.can({ type: "choose", handle })) actions.push({ key: "a", label: "make active", run: () => void acting.act(GitHub.choose(handle)) });
    if (via === "OAuth" && ghAvailable && canStartSignIn) actions.push({ key: "g", label: "use gh CLI", run: () => void importFromGh(handle) });
    if (lapsed && via === "Cli" && canStartSignIn) {
      actions.push({ key: "r", label: ghAvailable ? "sign in again (gh)" : "retry gh CLI", run: () => void importFromGh(handle) });
      actions.push({ key: "o", label: "use OAuth", run: startOAuth });
    }
    if (lapsed && via === "OAuth" && canStartSignIn) actions.push({ key: "r", label: "sign in again", run: startOAuth });
    actions.push({ key: "x", label: "remove", run: () => asker.ask({ kind: "Confirming", text: `Remove ${handle}?`, detail: "Sloperator stops acting as this GitHub account.", yes: "remove", run: () => void acting.act(GitHub.remove(handle)) }) });
    rows.push({ id: `github/${handle}`, line: <Text><Dot tone={tone} /> {handle} <Text color="gray">{name !== "" && name !== handle ? `${name} · ` : ""}{via === "Cli" ? "gh CLI" : "OAuth"}</Text> <Said tone={tone}>{label}</Said></Text>, actions });
  }

  const subscriptionActions: Action[] = [];
  if (accounts.length > 0) subscriptionActions.push({ key: "R", label: "refresh usage", run: () => void acting.act(Accounts.refreshUsage()) });
  subscriptionActions.push({ key: "L", label: localAccounts.checking ? "checking local accounts…" : "check local accounts", run: () => { void localAccounts.refresh(); } });
  rows.push({ id: "subscriptions", line: <Text bold>Subscriptions <Text color="gray">· the coding plans the agents run on</Text></Text>, actions: subscriptionActions });

  const vendor = Words.vendorSigning(accounts, signingId, vendorPairing, vendorSignIn);
  const signingBusy = vendor.busy;
  const activeProvider = vendor.provider;
  const againLabel = vendor.againLabel;

  for (const provider of Accounts.providers) {
    const roster: typeof rosters.Claude = rosters[provider];
    if (!roster.state) continue;
    const entries = accounts.filter((entry) => entry.provider === provider);
    const program = Accounts.vendors[provider].program;
    const cliEntry = tools.state[program];
    const ran = entries.find((entry) => entry.id === roster.state?.active);
    const another = RosterSpec.readyOthers(roster.state) > 0;
    const hasLocalEntry = entries.some((entry) => entry.local);
    const detectedLocal = !hasLocalEntry ? localAccounts.accounts.find((item) => item.provider === provider) : undefined;
    const beginAdd = async (entry?: AccountEntry) => {
      const found = await tools.check(program);
      if (found.path === "") return need(program, true);
      need(program, false);
      vendorSignIn.clear();
      await vendorSignIn.startBrowser(provider, entry);
    };
    const providerActions: Action[] = [];
    if (!signingBusy && cliEntry.phase !== "installing") providerActions.push({ key: "n", label: `add ${providerNames[provider]} account`, run: () => void beginAdd() });
    if (detectedLocal && !signingBusy && !acting.busy && cliEntry.phase !== "installing") {
      providerActions.push({ key: "l", label: `use local account (${detectedLocal.label})`, run: () => {
        vendorSignIn.clear();
        void vendorSignIn.takeLocal(provider).then((ok) => { if (ok) void localAccounts.refresh(); });
      } });
    }
    if (entries.length > 0) providerActions.push({ key: "t", label: roster.state.auto ? "stop switching by itself" : "switch by itself when one runs out", run: () => void acting.act(Accounts.setAuto(provider, !(roster.state?.auto ?? false))) });
    rows.push({ id: `provider/${provider}`, line: <Text><Text bold>{providerNames[provider]}</Text> <Text color="gray">{entries.length === 0 ? "· none yet" : `· ${entries.length} ${entries.length === 1 ? "account" : "accounts"}`}{entries.length > 0 ? ` · ${roster.state.auto ? "switches by itself" : "switches only when told"}` : ""}</Text></Text>, actions: providerActions });
    rows.push(cliRow(program, tools, needsCli.includes(program)));
    const signingHere = vendor.browserHere(provider);
    if (signingHere) {
      rows.push({
        id: `provider/${provider}/signing`,
        wrap: true,
        line: <Text><Said tone="Live">◌</Said> {againLabel ? `Sign in to ${againLabel} again in your browser` : `Sign in to ${providerNames[provider]} in your browser`}{vendorPairing.url !== "" ? <>: <Text color="cyan">{vendorPairing.url}</Text></> : null}{vendorPairing.code !== "" ? <Text color="gray"> · {vendorPairing.code}</Text> : null}</Text>,
        actions: [
          { key: "e", label: "enter the code the browser shows", run: () => asker.ask({ kind: "Typing", label: "Code from the browser", initial: "", done: (code) => void acting.act(Accounts.answer(code)) }) },
          ...(vendorPairing.url !== "" ? [{ key: "o", label: "open the browser again", run: () => { engine.runFork(Engine.opened(vendorPairing.url)); } }] : []),
          { key: "x", label: "cancel the sign-in", run: () => { vendorSignIn.cancel(); } },
        ],
      });
    }
    if (!vendorSignIn.busy && activeProvider === provider && vendorSignIn.failed !== "") rows.push(...failureRow(`provider/${provider}`, vendorSignIn.failed, vendorSignIn.why));
    if (roster.state.asking && ran) {
      const offers = entries.filter((entry) => {
        const state = accountStates.get(entry.id);
        return state !== undefined && AccountSpec.room(state) && roster.can({ type: "choose", id: entry.id, spent: false });
      });
      const ranState = accountStates.get(ran.id);
      const waits = ranState ? Words.nextReset(ranState, at) : "";
      rows.push({
        id: `provider/${provider}/asking`,
        wrap: true,
        line: <Text color="yellow">⚠ {ran.label} ran out. {another ? "Another account is ready." : "Nothing left."}{waits !== "" ? ` It ${waits}.` : ""}</Text>,
        actions: [
          ...(offers.length > 0 ? [{ key: "u", label: "use another account", run: () => asker.ask({ kind: "Choosing", title: `Use another ${providerNames[provider]} account`, options: offers.map((entry) => ({ id: entry.id, label: entry.label })), empty: "No account has room", pick: (id) => void acting.act(Accounts.choose(id)) }) }] : []),
          ...(!signingBusy && cliEntry.phase !== "installing" ? [{ key: "n", label: "add account", run: () => void beginAdd() }] : []),
          ...(roster.can({ type: "dismiss" }) ? [{ key: "w", label: "wait", run: () => void acting.act(Accounts.dismiss(provider)) }] : []),
        ],
      });
    }
    if (entries.length === 0) {
      const localAction = providerActions.find((action) => action.key === "l");
      rows.push({ id: `provider/${provider}/none`, line: <Text color="gray">  {detectedLocal ? `Signed in locally as ${detectedLocal.label}: l adds it without signing in again.` : `No ${providerNames[provider]} accounts added yet.`}</Text>, actions: detectedLocal && localAction ? [localAction] : [] });
    }
    for (const entry of entries) {
      const state = accountStates.get(entry.id);
      if (!state) continue;
      const { tone, label } = standingOf(state, roster.state.active === entry.id);
      const meta = [entry.plan, entry.ends > 0 ? `ends ${dayOf(entry.ends)}` : ""].filter((part) => part !== "").join(" · ");
      const showSession = Words.showsSession(provider, state);
      const longLabel = longNamed(state.long < 0 ? Accounts.vendors[provider].longDays : state.longDays);
      const actions: Action[] = [];
      if (state.login === "Lapsed" && !signingBusy && !acting.busy) actions.push({ key: "r", label: "sign in again", run: () => void beginAdd(entry) });
      if (roster.can({ type: "choose", id: entry.id, spent: !AccountSpec.room(state) })) actions.push({ key: "a", label: "make active", run: () => void acting.act(Accounts.choose(entry.id)) });
      if (signingId !== entry.id) actions.push({ key: "x", label: "remove", run: () => asker.ask({
        kind: "Confirming",
        text: `Remove ${entry.label}?`,
        detail: entry.local ? "Removes this account from Sloperator only. Your local CLI sign-in and files are not touched." : "It is signed out here and its sign-in is deleted.",
        yes: "remove",
        run: () => void acting.act(Accounts.remove(entry.id)).then((done) => { if (done !== undefined && entry.local) void localAccounts.refresh(); }),
      }) });
      rows.push({
        id: `account/${entry.id}`,
        line: <Text>
          <Dot tone={tone} /> {entry.label}{entry.local ? <Text color="gray"> (local)</Text> : null} <Said tone={tone}>{label}</Said>{meta !== "" ? <Text color="gray"> · {meta}</Text> : null}
          {showSession ? <Text>  5-hour <Said tone={meterTone(state.session)}>{meter(state.session)}</Said><Text color="gray"> {resetting(state.session, state.sessionReset, at)}</Text></Text> : null}
          <Text>  {longLabel} <Said tone={meterTone(state.long)}>{meter(state.long)}</Said><Text color="gray"> {resetting(state.long, state.longReset, at)}</Text></Text>
        </Text>,
        actions,
      });
    }
  }
  rows.push(...failureRow("subscriptions", acting.failed, acting.why));

  const signedIn = link.link === "SignedIn";
  const connect = async () => {
    const found = await tools.check("boat");
    if (found.path === "") return need("boat", true);
    need("boat", false);
    boatSigning.clear();
    await boatSigning.act(Boat.signIn());
  };
  const boatActions: Action[] = [];
  if (boat.can({ type: "startSignIn" }) && !boatSigning.busy && tools.state.boat.phase !== "installing") boatActions.push({ key: "b", label: "sign in", run: () => void connect() });
  if (boat.can({ type: "abandonSignIn" })) boatActions.push({ key: "x", label: "cancel", run: () => void boatActing.act(Boat.abandonSignIn()) });
  if (boat.can({ type: "signOut" })) boatActions.push({ key: "O", label: "sign out", run: () => void boatActing.act(Boat.signOut()) });
  rows.push({ id: "boat", line: <Text><Text bold>boat.dev</Text> <Text color="gray">{signedIn ? `· ${boatEntry.who || "connected"}` : link.link === "SigningIn" ? "· signing in…" : ""}</Text></Text>, actions: boatActions });
  rows.push(cliRow("boat", tools, needsCli.includes("boat") || boatEntry.missing));
  rows.push(...failureRow("boat", boatSigning.failed || boatActing.failed, boatSigning.failed ? boatSigning.why : boatActing.why));
  if (link.link === "SigningIn") {
    rows.push({ id: "boat/signing", wrap: true, actions: boatPairing.url !== "" ? [{ key: "o", label: "open the boat.dev page again", run: () => { engine.runFork(Engine.opened(boatPairing.url)); } }] : [], line: <Text><Said tone="Live">◌</Said> {boatPairing.url !== "" ? <>Approve boat.dev in your browser: <Text color="cyan">{boatPairing.url}</Text>{boatPairing.code !== "" ? <> · code <Text bold>{boatPairing.code}</Text></> : null}</> : "Starting boat.dev sign-in…"}</Text> });
  } else if (signedIn) {
    rows.push({ id: "boat/sizes", line: <Text color="gray">  Sizes: {Words.sizes.map((size) => `${size} ${BoatSpec.memoryOf(size)} GB ${Words.hourly(size)}${boatEntry.refused.includes(size) ? " (refused)" : ""}`).join(" · ")}</Text> });
    if (boxes.length === 0) rows.push({ id: "boat/none", line: <Text color="gray">  No boxes running. Projects that run in a container start one when needed.</Text> });
    for (const entry of boxes) {
      const state = boxStates.get(entry.id);
      if (!state) continue;
      const { tone, label } = Words.boxPhases[state.phase];
      const canStop = BoxSpec.enabled(state, { type: "stop" });
      rows.push({
        id: `box/${entry.id}`,
        line: <Text><Dot tone={tone} /> {entry.id} <Said tone={tone}>{label}</Said> <Text color="gray">{[entry.name, `${state.size} ${BoatSpec.memoryOf(state.size)} GB`, state.failedStart ? "last start failed" : "", state.phase === "Idle" ? `idle ${lasting(state.idleFor)} of ${lasting(BoxSpec.idleLimit)}` : "", state.upFor > 0 ? `up ${lasting(state.upFor)}` : "", dollars(BoxSpec.costCents(state))].filter((part) => part !== "").join(" · ")}</Text></Text>,
        actions: canStop ? [{ key: "S", label: "stop the box", run: () => void boatActing.act(Boat.stopBox(entry.id)) }] : [],
      });
    }
  }
  if ((accountLog?.length ?? 0) > 0) {
    rows.push({ id: "accounts/log", line: <Text><Text bold>Activity log</Text> <Text color="gray">· {Words.counted(accountLog?.length ?? 0, "line")}</Text></Text>, enter: { key: "enter", label: "read the activity log", run: () => asker.ask({ kind: "Reading", title: "Accounts activity", text: logText(accountLog ?? []) }) } });
  }
  return <Rows rows={rows} height={height} active={active} />;
}
