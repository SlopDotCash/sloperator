// spec/app/accounts/index.md, "Story: See what is left on each account"; spec/app/accounts/index.md, "Story: Stay signed in"; spec/app/accounts/roster.md, "Story: Switch the active account"; spec/app/accounts/roster.md, "Story: Keep working when an account runs out"; spec/app/github/index.md, "Story: Add a GitHub account"; spec/app/github/index.md, "Story: Switch the active GitHub account"; spec/app/boat/index.md, "Story: Connect boat.dev"; spec/app/boat/index.md, "Story: Give each job a machine that fits it"; spec/app/boat/box.md, "Story: Run a job off my Mac"
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, Input, Label, Spinner, cn } from "@repo/ui";
import { ChevronDown, ChevronRight, GitBranch, KeyRound, Laptop, Terminal, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useMachine as useAccount } from "../../gen/app__accounts.react.ts";
import { type Account, room } from "../../gen/app__accounts.ts";
import { useMachine as useRoster } from "../../gen/app__accounts__roster.react.ts";
import { readyOthers } from "../../gen/app__accounts__roster.ts";
import { useMachine as useBoatLink } from "../../gen/app__boat.react.ts";
import { memoryOf } from "../../gen/app__boat.ts";
import { useMachine as useBox } from "../../gen/app__boat__box.react.ts";
import { costCents, idleLimit } from "../../gen/app__boat__box.ts";
import { useMachine as useGitHub } from "../../gen/app__github.react.ts";
import * as Accounts from "../accounts.vibe";
import * as Boat from "../boat.vibe";
import { type Cli, opened } from "../engine.vibe";
import * as GitHub from "../github.vibe";
import type { AccountEntry, BoxEntry, Provider } from "../world.ts";
import { Dot, Failed, Meter, Out, Row, Screen, Tip, type Tone } from "./bits.tsx";
import { type Acting, type CliTools, type LocalAccounts, type VendorSignIn, dayOf, dollars, lasting, longNamed, providerNames, resetting, useAct, useCliTools, useDirectory, useLocalAccounts, useLocalGitHub, useSloperator, useVendorSignIn } from "./here.ts";
import { Logo } from "./Logo.tsx";
import { LogView } from "./LogView.tsx";
import { boxPhases, hourly, nextReset, sizes, vendorSigning, accountStanding, showsSession } from "./words.ts";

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
  const { tone, label } = accountStanding(state, active);
  return label === "Ran out" ? <RanOutDot state={state} /> : <Dot tone={tone} label={label} />;
}

type Opened = "No" | "Choosing" | "Waiting";

function InstalledTag({ on }: { on: boolean }) {
  return <span className={cn("rounded-full border px-2 py-0.5 text-xs font-medium", on ? "border-ok/35 bg-ok/10 text-ok" : "border-destructive/40 bg-destructive/10 text-destructive")}>{on ? "Installed" : "Not installed"}</span>;
}

function OnceInstalled({
  program,
  name,
  tools,
  onInstalled,
  children,
}: {
  program: Cli;
  name: string;
  tools: CliTools;
  onInstalled?: () => void;
  children?: ReactNode;
}) {
  const entry = tools.state[program];
  const runInstall = async () => {
    const result = await tools.install(program);
    if (result.ok) onInstalled?.();
  };
  if (entry.phase === "installing") {
    return (
      <>
        <Button size="sm" loading>Installing {name}…</Button>
        <Button variant="ghost" size="sm" onClick={() => tools.cancel(program)}>Cancel</Button>
      </>
    );
  }
  if (entry.cli.path !== "") return <>{children}</>;
  if (!entry.checked) return <Spinner size="sm" label={`Checking ${name}`} />;
  return (
    <>
      {entry.phase === "installed" && <Button variant="outline" size="sm" onClick={() => void tools.check(program)}>Check again</Button>}
      <Button size="sm" onClick={() => void runInstall()}>{entry.phase === "failed" ? `Retry installing ${name}` : `Install ${name}`}</Button>
    </>
  );
}

function InstallNote({ program, tools }: { program: Cli; tools: CliTools }) {
  const entry = tools.state[program];
  if (entry.phase === "installing" && entry.line !== "") return <p role="status" className="truncate font-mono text-xs text-muted-foreground">{entry.line}</p>;
  if (entry.phase === "failed" && entry.error !== "") return <Alert variant="destructive" className="wrap-break-word">{entry.error}</Alert>;
  if (entry.phase === "installed" && entry.cli.path === "" && entry.output !== "") return <p role="status" className="text-xs text-muted-foreground">{entry.output}</p>;
  return null;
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
  const [open, setOpen] = useState<Opened>("No");
  if (!state) return null;

  const waiting = state.signingIn || signing.busy;
  const ghPath = tools.state.gh.cli.path;
  const hasGh = ghPath !== "";
  const availableGh = hasGh ? localGh.handles.filter((handle) => !accounts.some((entry) => entry.handle === handle)) : [];
  const canStartSignIn = !acting.busy && !signing.busy && !state.signingIn && can({ type: "startSignIn" });

  const startOAuth = async () => {
    setOpen("Choosing");
    signing.clear();
    const done = await signing.act(GitHub.signIn());
    if (done !== undefined) setOpen("No");
  };

  const importFromGh = async (handle: string) => {
    signing.clear();
    const done = await signing.act(GitHub.takeFromThisMac(handle));
    if (done === undefined) return;
    setOpen("No");
    void localGh.refresh();
  };

  const refreshGh = async () => {
    const cli = await tools.check("gh");
    if (cli.path !== "") await localGh.refresh();
  };
  const checkingGh = tools.state.gh.phase === "checking" || localGh.checking;
  const openSignIn = () => {
    if (!waiting) {
      signing.clear();
      void refreshGh();
    }
    setOpen(waiting ? "Waiting" : "Choosing");
  };
  const shown = open === "Choosing" || (open === "Waiting" && waiting);

  const cancelSignIn = async () => {
    setOpen("No");
    if (can({ type: "abandonSignIn" })) await acting.act(GitHub.abandonSignIn());
    else if (signing.busy) signing.cancel();
  };

  return (
    <section aria-label="GitHub" data-story='spec/app/github/index.md, "Story: Add a GitHub account"' className="flex flex-col gap-3">
      <header className="flex min-h-8 flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <GitBranch size={16} aria-hidden="true" className="text-primary" />
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">GitHub</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OnceInstalled program="git" name="git" tools={tools} />
          <OnceInstalled program="gh" name="gh" tools={tools} onInstalled={() => void localGh.refresh()} />
          <Button size="sm" aria-label={waiting ? undefined : "Sign in to GitHub"} disabled={!waiting && !canStartSignIn} onClick={openSignIn}>{waiting ? "Signing in…" : "Sign In"}</Button>
        </div>
      </header>

      <InstallNote program="git" tools={tools} />
      <InstallNote program="gh" tools={tools} />

      <Failed tag={acting.failed || (shown ? "" : signing.failed)} why={acting.failed ? acting.why : signing.why} />

      <Dialog open={shown} onOpenChange={(next) => { if (!next) setOpen("No"); }}>
        <DialogContent>
          <DialogTitle>Sign in to GitHub</DialogTitle>
          {waiting ? (
            <div role="status" className="flex flex-col gap-3 text-sm">
              <div className="flex items-center gap-2.5">
                <Spinner size="sm" label="Waiting for GitHub sign-in" />
                <span>{pairing.url !== "" ? "Finish signing in to GitHub in your browser." : "Starting GitHub sign-in…"}</span>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => void cancelSignIn()}>Cancel</Button>
                {pairing.url !== "" && <Button variant="outline" onClick={() => { engine.runFork(opened(pairing.url)); }}>Open the browser again</Button>}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">Sloperator commits and opens pull requests as the GitHub account you choose. No repository bot is required.</p>
              {availableGh.map((handle) => (
                <Button key={handle} size="lg" disabled={!canStartSignIn} onClick={() => void importFromGh(handle)}>Use {handle} from gh</Button>
              ))}
              {!hasGh && (
                <>
                  <OnceInstalled program="gh" name="gh" tools={tools} onInstalled={() => void localGh.refresh()} />
                  <InstallNote program="gh" tools={tools} />
                </>
              )}
              {hasGh && availableGh.length === 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">To add an account with GitHub CLI, run this in a terminal and check again.</p>
                  <code className="rounded-md bg-muted p-2 text-sm">{ghPath.endsWith("/.local/bin/gh") ? "~/.local/bin/gh" : "gh"} auth login --hostname github.com --web</code>
                </div>
              )}
              {availableGh.length === 0 && tools.state.gh.phase !== "installing" && (
                <Button disabled={checkingGh || !canStartSignIn} onClick={() => void refreshGh()}>{checkingGh ? "Checking gh…" : "Check gh again"}</Button>
              )}
              <Button variant="outline" size="lg" disabled={!canStartSignIn} onClick={() => void startOAuth()}>Continue in the browser</Button>
            </div>
          )}
          <Failed tag={signing.failed} why={signing.why} />
        </DialogContent>
      </Dialog>

      {accounts.length > 0 && (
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
                  <Button variant="ghost" size="sm" className="w-8 px-0" disabled={acting.busy} aria-label={`Remove ${handle}`} onClick={() => onRemove(handle)}><X size={16} aria-hidden="true" /></Button>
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
  const renewing = useDirectory((directory) => directory.signing === entry.id);
  const { state } = useAccount(world.account(entry.id));
  const roster = useRoster(world.roster(provider));
  if (!state || !roster.state) return null;
  const isActive = roster.state.active === entry.id;
  const meta = [entry.plan, entry.ends > 0 ? `ends ${dayOf(entry.ends)}` : ""].filter((part) => part !== "").join(" · ");
  const showSession = showsSession(provider, state);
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
              <Tip text="Local CLI account on this computer">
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
        <Button variant="ghost" size="sm" className="w-8 px-0" disabled={acting.busy || renewing} aria-label={`Remove ${entry.label}`} onClick={() => onRemove(entry)}><X size={16} aria-hidden="true" /></Button>
      </div>
    </Row>
  );
}

function SignInInline({ label, onCancel }: { label?: string; onCancel: () => void }) {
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
            {label ? `Finish signing in to ${label} again in your browser` : "Finish in your browser"}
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
  onStartSignIn: (provider: Provider, entry: AccountEntry | undefined) => Promise<boolean>;
  onUseLocal: (provider: Provider) => Promise<boolean>;
  onCancelSignIn: () => void;
  onRemove: (entry: AccountEntry) => void;
}) {
  const { world } = useSloperator();
  const { state, can } = useRoster(world.roster(provider));
  const [open, setOpen] = useState<Opened>("No");
  const [renewing, setRenewing] = useState<AccountEntry | undefined>(undefined);
  if (!state) return null;

  const program = Accounts.vendors[provider].program;
  const cliEntry = tools.state[program];
  const auto = `auto-${provider}`;
  const ran = entries.find((entry) => entry.id === state.active);
  const another = readyOthers(state) > 0;
  const hasLocalEntry = entries.some((entry) => entry.local);
  const detectedLocal = !hasLocalEntry ? localAccounts.accounts.find((item) => item.provider === provider) : undefined;

  const signingHere = signingBusy && signingProvider === provider;
  const failedHere = !signingBusy && signingProvider === provider && vendorSignIn.failed !== "";
  const shown = open === "Choosing" || (open === "Waiting" && (signingHere || failedHere));
  const ready = !signingBusy && !acting.busy && cliEntry.phase !== "checking" && cliEntry.phase !== "installing";

  const openSignIn = () => {
    if (!signingBusy) {
      vendorSignIn.clear();
      setRenewing(undefined);
      if (Accounts.localProviders.includes(provider)) void localAccounts.refresh();
    }
    setOpen(signingHere ? "Waiting" : "Choosing");
  };

  const begin = async (entry: AccountEntry | undefined) => {
    setOpen("Choosing");
    const found = await tools.check(program);
    if (found.path === "" || await onStartSignIn(provider, entry)) setOpen("No");
  };

  const beginAgain = (entry: AccountEntry) => {
    vendorSignIn.clear();
    setRenewing(entry);
    void begin(entry);
  };

  const takeLocal = async () => {
    if (await onUseLocal(provider)) setOpen("No");
  };

  const shared: ProviderShared = {
    provider,
    acting,
    signingIn: signingBusy || cliEntry.cli.path === "",
    onAgain: beginAgain,
    onRemove,
  };

  return (
    <div role="group" aria-label={providerNames[provider]} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <header className="flex min-h-8 flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Logo of={provider} />
          <h3 className="font-display text-sm font-bold tracking-tight text-foreground">{providerNames[provider]}</h3>
          {cliEntry.cli.path !== "" && <InstalledTag on />}
          {provider === "Antigravity" && <span className="text-xs text-muted-foreground">Google account</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {entries.length > 0 && (
            <div className="flex items-center gap-2">
              <Checkbox id={auto} checked={state.auto} disabled={acting.busy} onCheckedChange={(on) => void acting.act(Accounts.setAuto(provider, on === true))} />
              <Label htmlFor={auto} className="text-xs text-muted-foreground">Switch automatically</Label>
            </div>
          )}
          <OnceInstalled
            program={program}
            name={providerNames[provider]}
            tools={tools}
            onInstalled={() => { if (Accounts.localProviders.includes(provider)) void localAccounts.refresh(); }}
          >
            <Button size="sm" aria-label={signingHere ? undefined : `Sign in to ${providerNames[provider]}`} disabled={signingBusy && !signingHere} onClick={openSignIn}>{signingHere ? "Signing in…" : "Sign In"}</Button>
          </OnceInstalled>
        </div>
      </header>

      <InstallNote program={program} tools={tools} />

      {!shown && failedHere && <Failed tag={vendorSignIn.failed} why={vendorSignIn.why} />}

      <Dialog open={shown} onOpenChange={(next) => { if (!next) setOpen("No"); }}>
        <DialogContent>
          <DialogTitle>Sign in to {renewing ? renewing.label : providerNames[provider]}</DialogTitle>
          {signingBrowserHere ? (
            <SignInInline label={signingAgainLabel} onCancel={() => { setOpen("No"); onCancelSignIn(); }} />
          ) : (
            <div className="flex flex-col gap-2">
              {detectedLocal && !renewing && <Button size="lg" disabled={!ready} loading={signingHere} onClick={() => void takeLocal()}>Use {detectedLocal.label}</Button>}
              <Button variant={detectedLocal && !renewing ? "outline" : "primary"} size="lg" disabled={!ready} onClick={() => void begin(renewing)}>Continue in the browser</Button>
            </div>
          )}
          {failedHere && <Failed tag={vendorSignIn.failed} why={vendorSignIn.why} />}
        </DialogContent>
      </Dialog>

      {state.asking && ran && (
        <Alert variant={another ? "warn" : "destructive"} className="flex flex-wrap items-center gap-3">
          <span className="font-semibold">{ran.label} ran out.</span>
          <span>{another ? "Another account is ready" : "Nothing left"}</span>
          <Waiting id={ran.id} />
          <span className="ml-auto flex flex-wrap gap-2">
            {entries.map((entry) => <Offer key={entry.id} entry={entry} {...shared} />)}
            <Button variant="outline" size="sm" disabled={acting.busy || signingBusy || cliEntry.cli.path === ""} onClick={openSignIn}>Sign In</Button>
            {can({ type: "dismiss" }) && <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.dismiss(provider))}>Wait</Button>}
          </span>
        </Alert>
      )}

      {entries.length > 0 && (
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
  if (!state) return null;

  const signedIn = state.link === "SignedIn";
  const connect = async () => {
    const found = await tools.check("boat");
    if (found.path === "") return;
    signing.clear();
    await signing.act(Boat.signIn());
  };

  return (
    <section aria-label="boat.dev" className="flex flex-col gap-3">
      <header className="flex min-h-8 flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Logo of="boat.dev" />
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">boat.dev</h2>
          {tools.state.boat.checked && <InstalledTag on={tools.state.boat.cli.path !== ""} />}
          {signedIn && (
            <>
              <Dot tone="Ok" label={boat.who ? `Connected as ${boat.who}` : "Connected"} />
              {boat.who !== "" && <span className="font-mono text-xs text-muted-foreground">{boat.who}</span>}
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {state.link === "SigningIn" && <Spinner size="sm" label="Waiting for the boat.dev sign-in" />}
          <OnceInstalled program="boat" name="boat" tools={tools} onInstalled={() => void acting.act(Boat.refresh())}>
            {can({ type: "startSignIn" }) && <Button size="sm" aria-label="Sign in to boat.dev" disabled={signing.busy || tools.state.boat.phase === "checking"} onClick={() => void connect()}>Sign In</Button>}
          </OnceInstalled>
          {can({ type: "abandonSignIn" }) && (
            <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(Boat.abandonSignIn())}>Cancel</Button>
          )}
          {can({ type: "signOut" }) && (
            <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Boat.signOut())}>Sign out</Button>
          )}
        </div>
      </header>

      <InstallNote program="boat" tools={tools} />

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
      ) : signedIn && (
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

  const signing = vendorSigning(accounts, signingId, vendorPairing, vendorSignIn);
  const signingBusy = signing.busy;
  const activeProvider = signing.provider;
  const signingAgainLabel = signing.againLabel;

  const startProviderSignIn = async (provider: Provider, entry: AccountEntry | undefined) => {
    vendorSignIn.clear();
    return vendorSignIn.startBrowser(provider, entry);
  };

  const takeLocalProviderAccount = async (provider: Provider) => {
    vendorSignIn.clear();
    const ok = await vendorSignIn.takeLocal(provider);
    if (ok) void localAccounts.refresh();
    return ok;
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

      <section aria-label="LLM providers" data-story='spec/app/accounts/index.md, "Story: See what is left on each account"' className="flex flex-col gap-3">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound size={16} aria-hidden="true" className="text-primary" />
            <h2 className="font-display text-base font-bold tracking-tight text-foreground">LLM providers</h2>
          </div>
          {accounts.length > 0 && (
            <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.refreshUsage())}>
              Refresh usage
            </Button>
          )}
        </header>
        <div className="flex flex-col gap-3">
          {Accounts.providers.map((provider) => {
            const signingBrowserHere = signing.browserHere(provider);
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
              ? "Removes this account from Sloperator only. Your local CLI sign-in and files on this computer are not touched."
              : "It is signed out on this computer and its sign-in is deleted."}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemovingAccount(undefined)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { if (removingAccount) void confirmRemoveAccount(removingAccount); }}>Confirm</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={removingGitHub !== undefined} onOpenChange={(open) => { if (!open) setRemovingGitHub(undefined); }}>
        <DialogContent>
          <DialogTitle>Remove {removingGitHub}?</DialogTitle>
          <p className="text-sm text-muted-foreground">Its saved token is deleted from this computer. Projects using it will pause until another account is signed in.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemovingGitHub(undefined)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { if (removingGitHub) void confirmRemoveGitHub(removingGitHub); }}>Confirm</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
