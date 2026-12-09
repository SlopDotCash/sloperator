// spec/app/accounts/index.md, "Story: See what is left on each account"; spec/app/accounts/index.md, "Story: Stay signed in"; spec/app/accounts/roster.md, "Story: Switch the active account"; spec/app/accounts/roster.md, "Story: Keep working when an account runs out"; spec/app/github/index.md, "Story: Add a GitHub account"; spec/app/github/index.md, "Story: Switch the active GitHub account"; spec/app/boat/index.md, "Story: Connect boat.dev"; spec/app/boat/index.md, "Story: Give each job a machine that fits it"; spec/app/boat/box.md, "Story: Run a job off my Mac"
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, Input, Label, Spinner, cn } from "@repo/ui";
import { Box, ChevronDown, ChevronRight, GitBranch, KeyRound, Laptop, Terminal } from "lucide-react";
import { useState } from "react";
import { useMachine as useAccount } from "../../gen/app__accounts.react.ts";
import { type Account, full, hasSession, room } from "../../gen/app__accounts.ts";
import { useMachine as useRoster } from "../../gen/app__accounts__roster.react.ts";
import { readyOthers } from "../../gen/app__accounts__roster.ts";
import { useMachine as useBoatLink } from "../../gen/app__boat.react.ts";
import { type Size, memoryOf, milliDollarsPerHourOf } from "../../gen/app__boat.ts";
import { useMachine as useBox } from "../../gen/app__boat__box.react.ts";
import { type Phase, costCents, idleLimit } from "../../gen/app__boat__box.ts";
import { useMachine as useGitHub } from "../../gen/app__github.react.ts";
import * as Accounts from "../accounts.vibe";
import * as Boat from "../boat.vibe";
import { type Cli, type InstallResult, githubClis, opened } from "../engine.vibe";
import * as GitHub from "../github.vibe";
import type { AccountEntry, BoxEntry, Provider } from "../world.ts";
import { Dot, Failed, Meter, Out, Row, Screen, Tip, type Tone } from "./bits.tsx";
import { type Acting, type CliTools, type LocalAccounts, type VendorSignIn, dayOf, dollars, lasting, longNamed, providerNames, resetting, useAct, useCliTools, useDirectory, useLocalAccounts, useLocalGitHub, useSloperator, useVendorSignIn } from "./here.ts";
import { LogView } from "./LogView.tsx";

const sizes: readonly Size[] = ["Small", "Standard", "Large", "XLarge"];
const hourly = (size: Size) => `$${(milliDollarsPerHourOf(size) / 1000).toFixed(3)}/h`;

const boxPhases: Record<Phase, { tone: Tone; label: string }> = {
  NoBox: { tone: "Idle", label: "Stopped" },
  Starting: { tone: "Live", label: "Starting" },
  Idle: { tone: "Ok", label: "Idle" },
  Busy: { tone: "Live", label: "Busy" },
  Stopping: { tone: "Warn", label: "Stopping" },
};

function nextReset(state: Account, at: number): string {
  const resets: number[] = [];
  if (state.session >= full && state.sessionReset > at) resets.push(state.sessionReset);
  if (state.long >= full && state.longReset > at) resets.push(state.longReset);
  if (resets.length === 0) return "";
  return resetting(full, Math.max(...resets), at);
}

function ActiveResetCountdown({ used, reset }: { used: number; reset: number }) {
  const at = useDirectory((directory) => directory.at);
  return <>{resetting(used, reset, at)}</>;
}

function RanOutDot({ state }: { state: Account }) {
  const at = useDirectory((directory) => directory.at);
  const until = nextReset(state, at);
  return <Dot tone="Warn" label="Ran out" tip={until !== "" ? `Ran out · ${until}` : "Ran out"} />;
}

function AccountStatusDot({ state, active }: { state: Account; active: boolean }) {
  if (state.login === "Lapsed") return <Dot tone="Bad" label="Sign-in lapsed" />;
  if (!room(state)) return <RanOutDot state={state} />;
  return active ? <Dot tone="Ok" label="Active" /> : <Dot tone="Idle" label="Ready" />;
}

function CliStrip({
  program,
  tools,
  emphasized = false,
  onInstalled,
}: {
  program: Cli;
  tools: CliTools;
  emphasized?: boolean;
  onInstalled?: (result: InstallResult) => void;
}) {
  const entry = tools.state[program];
  const installed = entry.cli.path !== "";
  const runInstall = async () => {
    const result = await tools.install(program);
    if (result.ok) onInstalled?.(result);
  };

  if (entry.phase === "installing") {
    return (
      <div role="status" className="flex items-center justify-between gap-2 rounded-md border border-info/35 bg-info/10 px-3 py-2 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Spinner size="sm" label={`Installing ${program}`} />
          <span className="shrink-0 font-mono font-semibold text-foreground">Installing {program}…</span>
          {entry.line !== "" && <span className="min-w-0 truncate font-mono text-muted-foreground">{entry.line}</span>}
        </div>
        <Button variant="ghost" size="sm" className="shrink-0" onClick={() => tools.cancel(program)}>Cancel</Button>
      </div>
    );
  }

  if (!entry.checked || entry.phase === "checking") {
    return (
      <div className="flex items-center gap-2 rounded-md border border-border bg-surface-well/60 px-3 py-1.5 text-xs text-muted-foreground">
        <Spinner size="sm" label={`Checking ${program}`} />
        <span className="font-mono">{program}</span>
        <span>Checking…</span>
      </div>
    );
  }

  if (installed) {
    const detail = entry.cli.version !== "" ? `${entry.cli.version} · ${entry.cli.path}` : entry.cli.path;
    return (
      <div className="flex items-center gap-2 rounded-md border border-border bg-surface-well/60 px-3 py-1.5 text-xs">
        <Dot tone="Ok" label={`${program} installed`} tip={entry.output !== "" ? `${program} installed · ${detail}` : `${program} ready · ${detail}`} />
        <span className="shrink-0 font-mono font-semibold text-foreground">{program}</span>
        <span title={detail} className="min-w-0 flex-1 truncate font-mono text-muted-foreground select-all">{detail}</span>
      </div>
    );
  }

  const waitingForAppleDialog = entry.phase === "installed" && entry.output !== "";
  return (
    <div
      role={entry.phase === "failed" ? "alert" : "status"}
      className={cn(
        "flex flex-col gap-1.5 rounded-md border px-3 py-2 text-xs",
        entry.phase === "failed"
          ? "border-destructive/45 bg-destructive/10"
          : emphasized
            ? "border-warn/60 bg-warn/10"
            : "border-border bg-surface-well/60",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Dot tone={entry.phase === "failed" ? "Bad" : "Warn"} label={`${program} not installed`} />
          <span className="font-mono font-semibold text-foreground">{program}</span>
          <span className="text-muted-foreground">{waitingForAppleDialog ? "Installer opened" : "Not installed"}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {waitingForAppleDialog && (
            <Button variant="outline" size="sm" onClick={() => void tools.check(program)}>Check again</Button>
          )}
          <Button variant={emphasized || entry.phase === "failed" ? "primary" : "outline"} size="sm" onClick={() => void runInstall()}>
            {entry.phase === "failed" ? `Retry install ${program}` : `Install ${program}`}
          </Button>
        </div>
      </div>
      {entry.error !== "" && <p className="font-mono wrap-break-word text-destructive">{entry.error}</p>}
      {waitingForAppleDialog && <p className="text-muted-foreground">{entry.output}</p>}
    </div>
  );
}

function GitHubSection({
  tools,
  onRemove,
}: {
  tools: CliTools;
  onRemove: (handle: string) => void;
}) {
  const { engine, world } = useSloperator();
  const { state, can } = useGitHub(world.github);
  const accounts = useDirectory((directory) => directory.github);
  const pairing = useDirectory((directory) => directory.pairing.github);
  const localGh = useLocalGitHub();
  const acting = useAct();
  const signing = useAct();
  if (!state) return null;

  const availableGh = localGh.handles.filter((handle) => !accounts.some((entry) => entry.handle === handle));
  const canStartSignIn = !acting.busy && !signing.busy && !state.signingIn && can({ type: "startSignIn" });

  const startOAuth = async () => {
    signing.clear();
    await signing.act(GitHub.signIn());
  };

  const importFromGh = async (handle: string) => {
    signing.clear();
    const done = await signing.act(GitHub.takeFromThisMac(handle));
    if (done !== undefined) void localGh.refresh();
  };

  const cancelSignIn = async () => {
    if (can({ type: "abandonSignIn" })) await acting.act(GitHub.abandonSignIn());
    else if (signing.busy) signing.cancel();
  };

  return (
    <section aria-label="GitHub" className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <GitBranch size={16} aria-hidden="true" className="text-primary" />
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">GitHub</h2>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{accounts.length}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {availableGh.map((handle) => (
            <Button
              key={handle}
              variant="outline"
              size="sm"
              disabled={!canStartSignIn}
              onClick={() => void importFromGh(handle)}
            >
              Use {handle} from gh
            </Button>
          ))}
          {tools.state.gh.cli.path !== "" && (
            <Button variant="ghost" size="sm" disabled={localGh.checking} onClick={() => void localGh.refresh()}>
              {localGh.checking ? "Checking gh…" : "Check gh"}
            </Button>
          )}
          <Button
            size="sm"
            disabled={!canStartSignIn}
            onClick={() => void startOAuth()}
          >
            Sign in with GitHub
          </Button>
        </div>
      </header>

      <div className="grid gap-2 sm:grid-cols-2">
        {githubClis.map((program) => (
          <CliStrip
            key={program}
            program={program}
            tools={tools}
            onInstalled={program === "gh" ? () => { void localGh.refresh(); } : undefined}
          />
        ))}
      </div>

      {(state.signingIn || signing.busy) && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-info/35 bg-info/10 px-4 py-3 text-sm">
          <div className="flex items-center gap-2.5">
            <Spinner size="sm" label="Waiting for GitHub sign-in" />
            <span className="text-foreground">
              {pairing.url !== "" ? "Complete GitHub sign-in in your browser via app.slop.cash…" : "Starting GitHub sign-in via app.slop.cash…"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {pairing.url !== "" && (
              <Button variant="outline" size="sm" onClick={() => { engine.runFork(opened(pairing.url)); }}>
                Re-open browser
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => void cancelSignIn()}>Cancel</Button>
          </div>
        </div>
      )}

      <Failed tag={signing.failed || acting.failed} why={signing.failed ? signing.why : acting.why} />

      {accounts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          No GitHub account connected yet. Sign in with GitHub via app.slop.cash or import an account from <span className="font-mono">gh</span>.
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {accounts.map(({ handle, name, via }) => {
            const lapsed = state.lapsed.includes(handle);
            const isActive = handle === state.active;
            const tone: Tone = lapsed ? "Bad" : isActive ? "Ok" : "Idle";
            const label = lapsed ? "Sign-in lapsed" : isActive ? "Active" : "Ready";
            const ghAvailable = localGh.handles.includes(handle);
            return (
              <Row key={handle} className="flex-wrap gap-y-2 px-4 py-3 first:rounded-t-lg last:rounded-b-lg">
                <Dot tone={tone} label={label} tip={`${label} · ${via === "Cli" ? "gh CLI" : "OAuth"}`} />
                <div className="flex min-w-44 basis-44 flex-1 flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className={cn("truncate text-sm text-foreground", isActive ? "font-semibold" : "font-medium")}>{handle}</span>
                    <Tip text={via === "Cli" ? "Signed in via gh CLI" : "Signed in via OAuth"}>
                      {via === "Cli"
                        ? <Terminal size={13} aria-label="gh CLI" className="shrink-0 text-muted-foreground" />
                        : <KeyRound size={13} aria-label="OAuth" className="shrink-0 text-muted-foreground" />}
                    </Tip>
                  </div>
                  {name !== "" && name !== handle && <span className="truncate text-xs text-muted-foreground">{name}</span>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {via === "OAuth" && ghAvailable && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canStartSignIn}
                      onClick={() => void importFromGh(handle)}
                    >
                      Use gh CLI
                    </Button>
                  )}
                  {lapsed && via === "Cli" && (
                    <>
                      <Button
                        size="sm"
                        disabled={!canStartSignIn}
                        onClick={() => void importFromGh(handle)}
                      >
                        {ghAvailable ? "Sign in again (gh)" : "Retry gh CLI"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!canStartSignIn}
                        onClick={() => void startOAuth()}
                      >
                        Use OAuth
                      </Button>
                    </>
                  )}
                  {lapsed && via === "OAuth" && (
                    <Button size="sm" disabled={!canStartSignIn} onClick={() => void startOAuth()}>Sign in again</Button>
                  )}
                  {can({ type: "choose", handle }) && (
                    <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(GitHub.choose(handle))}>Make active</Button>
                  )}
                  <Button variant="ghost" size="sm" disabled={acting.busy} aria-label={`Remove ${handle}`} onClick={() => onRemove(handle)}>Remove</Button>
                </div>
              </Row>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface ProviderShared {
  provider: Provider;
  acting: Acting;
  signingIn: boolean;
  onAgain: (entry: AccountEntry) => void;
  onRemove: (entry: AccountEntry) => void;
}

function Waiting({ id }: { id: string }) {
  const { world } = useSloperator();
  const { state } = useAccount(world.account(id));
  const at = useDirectory((directory) => directory.at);
  return state ? <span className="font-mono text-xs text-muted-foreground tabular-nums">{state.login === "Lapsed" ? "sign in again" : nextReset(state, at)}</span> : null;
}

function Offer({ entry, provider, acting }: ProviderShared & { entry: AccountEntry }) {
  const { world } = useSloperator();
  const { state } = useAccount(world.account(entry.id));
  const { can } = useRoster(world.roster(provider));
  if (!state || !room(state) || !can({ type: "choose", id: entry.id, spent: false })) return null;
  return <Button size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.choose(entry.id))}>Use {entry.label}</Button>;
}

function AccountRow({ entry, provider, acting, signingIn, onAgain, onRemove }: ProviderShared & { entry: AccountEntry }) {
  const { world } = useSloperator();
  const { state } = useAccount(world.account(entry.id));
  const roster = useRoster(world.roster(provider));
  if (!state || !roster.state) return null;
  const isActive = roster.state.active === entry.id;
  const meta = [entry.plan, entry.ends > 0 ? `ends ${dayOf(entry.ends)}` : ""].filter((part) => part !== "").join(" · ");
  const showSession = hasSession(provider) && (state.session >= 0 || (state.long < 0 && provider !== "ChatGPT"));
  const sessionReset = state.session > 0 && state.sessionReset > 0 ? <ActiveResetCountdown used={state.session} reset={state.sessionReset} /> : undefined;
  const longReset = state.long > 0 && state.longReset > 0 ? <ActiveResetCountdown used={state.long} reset={state.longReset} /> : undefined;
  return (
    <Row className="flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5 transition-colors duration-fast ease-standard last:rounded-b-lg hover:bg-surface-raised/40">
      <div className="flex min-w-44 basis-48 items-center gap-3 sm:w-52 sm:shrink-0">
        <AccountStatusDot state={state} active={isActive} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <span className={cn("truncate text-sm text-foreground", isActive ? "font-semibold" : "font-medium")}>{entry.label}</span>
            {entry.local && (
              <Tip text="Local CLI account on this Mac">
                <Laptop size={13} aria-label="Local CLI account" className="shrink-0 text-muted-foreground" />
              </Tip>
            )}
          </div>
          {meta !== "" && <span className="truncate font-mono text-xs text-muted-foreground tabular-nums">{meta}</span>}
        </div>
      </div>
      <div className="flex min-w-60 basis-60 flex-1 flex-col gap-1.5 font-mono tabular-nums">
        {showSession && <Meter label="5-hour" used={state.session}>{sessionReset}</Meter>}
        <Meter label={longNamed(state.long < 0 ? Accounts.vendors[provider].longDays : state.longDays)} used={state.long}>{longReset}</Meter>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {state.login === "Lapsed" && <Button size="sm" disabled={acting.busy || signingIn} onClick={() => onAgain(entry)}>Sign in again</Button>}
        {roster.can({ type: "choose", id: entry.id, spent: !room(state) }) && <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.choose(entry.id))}>Make active</Button>}
        <Button variant="ghost" size="sm" disabled={acting.busy} aria-label={`Remove ${entry.label}`} onClick={() => onRemove(entry)}>Remove</Button>
      </div>
    </Row>
  );
}

function SignInInline({ provider, label, onCancel }: { provider: Provider; label?: string; onCancel: () => void }) {
  const asked = useDirectory((directory) => directory.pairing.vendor);
  const answering = useAct();
  const [code, setCode] = useState("");
  const send = async () => {
    await answering.act(Accounts.answer(code));
    setCode("");
  };
  return (
    <div className="flex flex-col gap-2.5 rounded-md border border-info/35 bg-info/10 p-3.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Spinner size="sm" label="Waiting for the sign-in" />
          <span className="font-medium text-foreground">
            {label ? `Sign in to ${label} again in your browser` : `Sign in to ${providerNames[provider]} in your browser`}
          </span>
        </div>
        <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
      </div>
      {asked.url !== "" && <Out href={asked.url} className="self-start text-xs text-primary">Open the sign-in page</Out>}
      {asked.code !== "" && <p role="status" className="rounded-md border border-border bg-surface-well px-3 py-2 font-mono text-xs text-foreground tabular-nums select-all">{asked.code}</p>}
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <Input aria-label="Code from the sign-in page" placeholder="Code from the sign-in page, or leave blank to press Enter" value={code} onChange={(event) => setCode(event.target.value)} className="font-mono text-xs tabular-nums" />
        <Button type="submit" variant="outline" size="sm" disabled={answering.busy}>Send</Button>
      </form>
      <Failed tag={answering.failed} why={answering.why} />
    </div>
  );
}

function ProviderCard({
  provider,
  entries,
  tools,
  localAccounts,
  acting,
  vendorSignIn,
  signingBusy,
  signingProvider,
  signingBrowserHere,
  signingAgainLabel,
  onStartSignIn,
  onUseLocal,
  onCancelSignIn,
  onRemove,
}: {
  provider: Provider;
  entries: readonly AccountEntry[];
  tools: CliTools;
  localAccounts: LocalAccounts;
  acting: Acting;
  vendorSignIn: VendorSignIn;
  signingBusy: boolean;
  signingProvider: Provider | undefined;
  signingBrowserHere: boolean;
  signingAgainLabel: string | undefined;
  onStartSignIn: (provider: Provider, entry: AccountEntry | undefined) => Promise<void>;
  onUseLocal: (provider: Provider) => Promise<void>;
  onCancelSignIn: () => void;
  onRemove: (entry: AccountEntry) => void;
}) {
  const { world } = useSloperator();
  const { state, can } = useRoster(world.roster(provider));
  const [needsCli, setNeedsCli] = useState(false);
  if (!state) return null;

  const program = Accounts.vendors[provider].program;
  const cliEntry = tools.state[program];
  const auto = `auto-${provider}`;
  const ran = entries.find((entry) => entry.id === state.active);
  const another = readyOthers(state) > 0;
  const hasLocalEntry = entries.some((entry) => entry.local);
  const detectedLocal = !hasLocalEntry ? localAccounts.accounts.find((item) => item.provider === provider) : undefined;

  const beginAdd = async () => {
    const found = await tools.check(program);
    if (found.path === "") {
      setNeedsCli(true);
      return;
    }
    setNeedsCli(false);
    await onStartSignIn(provider, undefined);
  };

  const beginAgain = async (entry: AccountEntry) => {
    const found = await tools.check(program);
    if (found.path === "") {
      setNeedsCli(true);
      return;
    }
    setNeedsCli(false);
    await onStartSignIn(provider, entry);
  };

  const shared: ProviderShared = {
    provider,
    acting,
    signingIn: signingBusy,
    onAgain: (entry) => void beginAgain(entry),
    onRemove,
  };

  return (
    <div aria-label={providerNames[provider]} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h3 className="font-display text-sm font-bold tracking-tight text-foreground">{providerNames[provider]}</h3>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">{entries.length}</span>
          {provider === "Antigravity" && <span className="text-xs text-muted-foreground">Google account</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {entries.length > 0 && (
            <div className="flex items-center gap-2">
              <Checkbox id={auto} checked={state.auto} disabled={acting.busy} onCheckedChange={(on) => void acting.act(Accounts.setAuto(provider, on === true))} />
              <Label htmlFor={auto} className="text-xs text-muted-foreground">Switch automatically</Label>
            </div>
          )}
          {detectedLocal && (
            <Button
              size="sm"
              disabled={signingBusy || acting.busy || cliEntry.phase === "installing"}
              onClick={() => void onUseLocal(provider)}
            >
              Use local account ({detectedLocal.label})
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={signingBusy || cliEntry.phase === "installing"}
            onClick={() => void beginAdd()}
          >
            Add {providerNames[provider]} account
          </Button>
        </div>
      </header>

      <CliStrip
        program={program}
        tools={tools}
        emphasized={needsCli}
        onInstalled={() => {
          setNeedsCli(false);
          if (Accounts.localProviders.includes(provider)) void localAccounts.refresh();
        }}
      />

      {signingBrowserHere && (
        <SignInInline provider={provider} label={signingAgainLabel} onCancel={onCancelSignIn} />
      )}

      {!signingBusy && signingProvider === provider && vendorSignIn.failed !== "" && (
        <Failed tag={vendorSignIn.failed} why={vendorSignIn.why} />
      )}

      {state.asking && ran && (
        <Alert variant={another ? "warn" : "destructive"} className="flex flex-wrap items-center gap-3">
          <span className="font-semibold">{ran.label} ran out.</span>
          <span>{another ? "Another account is ready" : "Nothing left"}</span>
          <Waiting id={ran.id} />
          <span className="ml-auto flex flex-wrap gap-2">
            {entries.map((entry) => <Offer key={entry.id} entry={entry} {...shared} />)}
            <Button variant="outline" size="sm" disabled={acting.busy || signingBusy} onClick={() => void beginAdd()}>Add account</Button>
            {can({ type: "dismiss" }) && <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.dismiss(provider))}>Wait</Button>}
          </span>
        </Alert>
      )}

      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {detectedLocal
            ? `Signed in locally as ${detectedLocal.label}. Click “Use local account” to add it without signing in again.`
            : `No ${providerNames[provider]} accounts added yet.`}
        </p>
      ) : (
        <ul className="-mx-4 -mb-4 divide-y divide-border rounded-b-lg border-t border-border">
          {entries.map((entry) => <AccountRow key={entry.id} entry={entry} {...shared} />)}
        </ul>
      )}
    </div>
  );
}

function BoxRow({ entry, acting }: { entry: BoxEntry; acting: Acting }) {
  const { world } = useSloperator();
  const { state, can } = useBox(world.box(entry.id));
  if (!state) return null;
  const { tone, label } = boxPhases[state.phase];
  return (
    <Row className="flex-wrap gap-y-2 px-4 py-3 first:rounded-t-lg last:rounded-b-lg">
      <div className="flex min-w-44 basis-44 flex-1 items-center gap-3">
        <Dot tone={tone} label={label} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-foreground">{entry.id}</span>
          <span className="truncate font-mono text-xs text-muted-foreground tabular-nums">
            {[entry.name, `${state.size} ${memoryOf(state.size)} GB`, state.failedStart ? "last start failed" : ""].filter((part) => part !== "").join(" · ")}
          </span>
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-4">
        {state.phase === "Idle" && (
          <Tip text={`Idle ${lasting(state.idleFor)} before auto-stop`} align="end">
            <div className="flex flex-col items-end gap-1">
              <span className="text-xs text-muted-foreground">Idle</span>
              <div role="meter" aria-label="Idle time before it stops" aria-valuemin={0} aria-valuemax={idleLimit} aria-valuenow={Math.min(idleLimit, state.idleFor)} aria-valuetext={`idle ${lasting(state.idleFor)}`} className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-surface-raised">
                <div className="h-full rounded-full bg-warn" style={{ width: `${Math.min(100, (state.idleFor / idleLimit) * 100)}%` }} />
              </div>
            </div>
          </Tip>
        )}
        <div className="flex w-16 shrink-0 flex-col items-end">
          <span className="text-xs text-muted-foreground">Up time</span>
          <span aria-label="Up time" className="font-mono text-xs text-foreground tabular-nums">{lasting(state.upFor)}</span>
        </div>
        <div className="flex w-16 shrink-0 flex-col items-end">
          <span className="text-xs text-muted-foreground">Est. cost</span>
          <span aria-label="Cost so far" className="font-mono text-sm font-bold text-foreground tabular-nums">{dollars(costCents(state))}</span>
        </div>
        <span className="flex w-16 shrink-0 justify-end">
          {can({ type: "stop" }) && (
            <Button variant="outline" size="sm" disabled={acting.busy} aria-label={`Stop the box of ${entry.id}`} onClick={() => void acting.act(Boat.stopBox(entry.id))}>Stop</Button>
          )}
        </span>
      </div>
    </Row>
  );
}

function BoatSection({ tools }: { tools: CliTools }) {
  const { world } = useSloperator();
  const { state, can } = useBoatLink(world.boat);
  const boat = useDirectory((directory) => directory.boat);
  const pairing = useDirectory((directory) => directory.pairing.boat);
  const boxes = useDirectory((directory) => directory.boxes);
  const acting = useAct();
  const signing = useAct();
  const [needsCli, setNeedsCli] = useState(false);
  if (!state) return null;

  const signedIn = state.link === "SignedIn";
  const connect = async () => {
    const found = await tools.check("boat");
    if (found.path === "") {
      setNeedsCli(true);
      return;
    }
    setNeedsCli(false);
    signing.clear();
    await signing.act(Boat.signIn());
  };

  return (
    <section aria-label="boat.dev" className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Box size={16} aria-hidden="true" className="text-primary" />
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">boat.dev</h2>
          {signedIn && (
            <>
              <Dot tone="Ok" label={boat.who ? `Connected as ${boat.who}` : "Connected"} />
              {boat.who !== "" && <span className="font-mono text-xs text-muted-foreground">{boat.who}</span>}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {state.link === "SigningIn" && <Spinner size="sm" label="Waiting for the boat.dev sign-in" />}
          {can({ type: "startSignIn" }) && (
            <Button size="sm" disabled={signing.busy || tools.state.boat.phase === "installing"} onClick={() => void connect()}>Connect boat.dev</Button>
          )}
          {can({ type: "abandonSignIn" }) && (
            <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(Boat.abandonSignIn())}>Cancel</Button>
          )}
          {can({ type: "signOut" }) && (
            <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Boat.signOut())}>Sign out</Button>
          )}
        </div>
      </header>

      <CliStrip
        program="boat"
        tools={tools}
        emphasized={needsCli || boat.missing}
        onInstalled={() => {
          setNeedsCli(false);
          void acting.act(Boat.refresh());
        }}
      />

      <Failed tag={signing.failed || acting.failed} why={signing.failed ? signing.why : acting.why} />

      {state.link === "SigningIn" ? (
        pairing.url !== "" ? (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-info/35 bg-info/10 px-4 py-3">
            <span className="text-sm text-muted-foreground">Type this code on boat.dev</span>
            {pairing.code !== "" && <code aria-label="Sign-in code" className="font-mono text-2xl font-bold tracking-widest text-foreground tabular-nums select-all">{pairing.code}</code>}
            <Out href={pairing.url} className="text-sm text-primary">Open the sign-in page</Out>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
            <Spinner size="sm" label="Starting boat.dev sign-in" />
            <span>Starting boat.dev sign-in…</span>
          </div>
        )
      ) : !signedIn ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          Optional: connect boat.dev to run repository builds, tests, and outside contributor code in isolated cloud containers instead of on this Mac.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <ul aria-label="Machine sizes" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {sizes.map((size) => {
              const refused = boat.refused.includes(size);
              return (
                <li key={size} aria-label={`${size}${refused ? ", not in your plan" : ""}`} className={cn("flex flex-col rounded-md border border-border bg-card px-3 py-2", refused && "opacity-50")}>
                  <span className="text-xs text-muted-foreground">{size}</span>
                  <span className="font-mono text-base font-bold text-foreground tabular-nums">{memoryOf(size)} GB</span>
                  <span className={cn("font-mono text-xs text-muted-foreground tabular-nums", refused && "line-through")}>{hourly(size)}</span>
                </li>
              );
            })}
          </ul>
          {boxes.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-4 py-3 text-xs text-muted-foreground">
              No boxes running. Projects configured to run in a container start a box on demand.
            </p>
          ) : (
            <ul aria-label="Boxes" className="divide-y divide-border rounded-lg border border-border bg-card">
              {boxes.map((entry) => <BoxRow key={entry.id} entry={entry} acting={acting} />)}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function AccountsActivityLog() {
  const logCount = useDirectory((directory) => directory.logs.accounts?.length ?? 0);
  const [open, setOpen] = useState(false);
  if (logCount === 0) return null;
  return (
    <section aria-label="Account activity log" className="flex flex-col rounded-lg border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((shownNow) => !shownNow)}
        className="flex items-center justify-between gap-3 rounded-lg px-4 py-2.5 text-left transition-colors duration-fast ease-standard outline-none hover:bg-surface-raised/40 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-widest text-muted-foreground uppercase">
          {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          <Terminal size={14} aria-hidden="true" />
          <span>Activity log</span>
        </span>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">{logCount}</span>
      </button>
      {open && (
        <div className="border-t border-border p-3">
          <LogView name="accounts" label="Accounts activity log" className="h-48" />
        </div>
      )}
    </section>
  );
}

function providerFromSigningId(signingId: string, accounts: readonly AccountEntry[]): Provider | undefined {
  if (signingId === "") return undefined;
  const known = accounts.find((entry) => entry.id === signingId);
  if (known) return known.provider;
  const lower = signingId.toLowerCase();
  return Accounts.providers.find((provider) => lower.startsWith(`${provider.toLowerCase()}-`));
}

export function AccountsScreen() {
  const accounts = useDirectory((directory) => directory.accounts);
  const signingId = useDirectory((directory) => directory.signing);
  const vendorPairing = useDirectory((directory) => directory.pairing.vendor);
  const tools = useCliTools();
  const localAccounts = useLocalAccounts();
  const acting = useAct();
  const vendorSignIn = useVendorSignIn();
  const [removingAccount, setRemovingAccount] = useState<AccountEntry | undefined>(undefined);
  const [removingGitHub, setRemovingGitHub] = useState<string | undefined>(undefined);

  const directorySigningProvider = providerFromSigningId(signingId, accounts);
  const directoryHasPairing = signingId !== "" || vendorPairing.url !== "" || vendorPairing.code !== "";
  const signingBusy = vendorSignIn.busy || directoryHasPairing;
  const activeProvider = vendorSignIn.busy
    ? vendorSignIn.provider
    : directorySigningProvider ?? vendorSignIn.provider;
  const signingAgainLabel = vendorSignIn.againLabel ?? (signingId !== "" ? accounts.find((entry) => entry.id === signingId)?.label : undefined);

  const startProviderSignIn = async (provider: Provider, entry: AccountEntry | undefined) => {
    vendorSignIn.clear();
    await vendorSignIn.startBrowser(provider, entry);
  };

  const takeLocalProviderAccount = async (provider: Provider) => {
    vendorSignIn.clear();
    const ok = await vendorSignIn.takeLocal(provider);
    if (ok) void localAccounts.refresh();
  };

  const cancelProviderSignIn = () => {
    vendorSignIn.cancel();
  };

  const confirmRemoveAccount = async (entry: AccountEntry) => {
    setRemovingAccount(undefined);
    const done = await acting.act(Accounts.remove(entry.id));
    if (done !== undefined && entry.local) void localAccounts.refresh();
  };

  const confirmRemoveGitHub = async (handle: string) => {
    setRemovingGitHub(undefined);
    await acting.act(GitHub.remove(handle));
  };

  return (
    <Screen title="Accounts">
      <GitHubSection tools={tools} onRemove={setRemovingGitHub} />

      <section aria-label="LLM providers" className="flex flex-col gap-3">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound size={16} aria-hidden="true" className="text-primary" />
            <h2 className="font-display text-base font-bold tracking-tight text-foreground">LLM providers</h2>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{accounts.length}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {accounts.length > 0 && (
              <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.refreshUsage())}>
                Refresh usage
              </Button>
            )}
            <Button variant="ghost" size="sm" disabled={localAccounts.checking} onClick={() => void localAccounts.refresh()}>
              {localAccounts.checking ? "Checking local accounts…" : "Check local accounts"}
            </Button>
          </div>
        </header>
        <div className="flex flex-col gap-3">
          {Accounts.providers.map((provider) => {
            const signingBrowserHere = activeProvider === provider
              && ((vendorSignIn.busy && vendorSignIn.mode === "browser") || directoryHasPairing);
            return (
              <ProviderCard
                key={provider}
                provider={provider}
                entries={accounts.filter((entry) => entry.provider === provider)}
                tools={tools}
                localAccounts={localAccounts}
                acting={acting}
                vendorSignIn={vendorSignIn}
                signingBusy={signingBusy}
                signingProvider={activeProvider}
                signingBrowserHere={signingBrowserHere}
                signingAgainLabel={signingAgainLabel}
                onStartSignIn={startProviderSignIn}
                onUseLocal={takeLocalProviderAccount}
                onCancelSignIn={cancelProviderSignIn}
                onRemove={setRemovingAccount}
              />
            );
          })}
        </div>
        <Failed tag={acting.failed} why={acting.why} />
      </section>

      <BoatSection tools={tools} />

      <AccountsActivityLog />

      <Dialog open={removingAccount !== undefined} onOpenChange={(open) => { if (!open) setRemovingAccount(undefined); }}>
        <DialogContent>
          <DialogTitle>Remove {removingAccount?.label}?</DialogTitle>
          <p className="text-sm text-muted-foreground">
            {removingAccount?.local
              ? "Removes this account from Sloperator only. Your local CLI sign-in and files on this Mac are not touched."
              : "It is signed out on this Mac and its sign-in is deleted."}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemovingAccount(undefined)}>Keep</Button>
            <Button variant="destructive" onClick={() => { if (removingAccount) void confirmRemoveAccount(removingAccount); }}>Remove</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={removingGitHub !== undefined} onOpenChange={(open) => { if (!open) setRemovingGitHub(undefined); }}>
        <DialogContent>
          <DialogTitle>Remove {removingGitHub}?</DialogTitle>
          <p className="text-sm text-muted-foreground">Its saved token is deleted from this Mac. Projects using it will pause until another account is signed in.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemovingGitHub(undefined)}>Keep</Button>
            <Button variant="destructive" onClick={() => { if (removingGitHub) void confirmRemoveGitHub(removingGitHub); }}>Remove</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
