// spec/app/accounts/index.md, "Story: See what is left on each account"; spec/app/accounts/index.md, "Story: Stay signed in"; spec/app/accounts/roster.md, "Story: Switch the active account"; spec/app/accounts/roster.md, "Story: Keep working when an account runs out"
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Input, Label, Spinner } from "@repo/ui";
import { useState } from "react";
import { useMachine as useAccount } from "../../gen/app__accounts.react.ts";
import { type Account, full, hasSession, room } from "../../gen/app__accounts.ts";
import { useMachine as useRoster } from "../../gen/app__accounts__roster.react.ts";
import { readyOthers } from "../../gen/app__accounts__roster.ts";
import * as Accounts from "../accounts.vibe";
import type { AccountEntry, Provider } from "../world.ts";
import { Dot, Failed, Meter, Out, Row, Screen, type Tone } from "./bits.tsx";
import { type Acting, installs, useAct, useDirectory, useSloperator } from "./here.ts";

const named: Record<Provider, string> = { Claude: "Claude", ChatGPT: "ChatGPT", Grok: "Grok Build", Gemini: "Gemini" };

function lasting(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}

const resetting = (used: number, reset: number, at: number) => (used > 0 && reset > at ? `resets in ${lasting(reset - at)}` : "");
const longNamed = (days: number) => (days === 1 ? "Daily" : days === 7 ? "Weekly" : days >= 28 ? "Monthly" : `${days}-day`);
const dayOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

function standing(state: Account, active: boolean): { tone: Tone; label: string } {
  if (state.login === "Lapsed") return { tone: "Bad", label: "Sign-in lapsed" };
  if (!room(state)) return { tone: "Warn", label: "Ran out" };
  return active ? { tone: "Ok", label: "Active" } : { tone: "Idle", label: "Ready" };
}

function nextReset(state: Account, at: number): string {
  if (state.session >= full) return resetting(state.session, state.sessionReset, at);
  return state.long >= full ? resetting(state.long, state.longReset, at) : "";
}

interface Shared {
  provider: Provider;
  at: number;
  acting: Acting;
  signingIn: boolean;
  onAgain: (entry: AccountEntry) => void;
  onRemove: (entry: AccountEntry) => void;
}

function Waiting({ id, at }: { id: string; at: number }) {
  const { world } = useSloperator();
  const { state } = useAccount(world.account(id));
  return state ? <span className="text-muted-foreground">{state.login === "Lapsed" ? "sign in again" : nextReset(state, at)}</span> : null;
}

function Offer({ entry, provider, acting }: Shared & { entry: AccountEntry }) {
  const { world } = useSloperator();
  const { state } = useAccount(world.account(entry.id));
  const { can } = useRoster(world.roster(provider));
  if (!state || !room(state) || !can({ type: "choose", id: entry.id, spent: false })) return null;
  return <Button size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.choose(entry.id))}>Use {entry.label}</Button>;
}

function AccountRow({ entry, provider, at, acting, signingIn, onAgain, onRemove }: Shared & { entry: AccountEntry }) {
  const { world } = useSloperator();
  const { state } = useAccount(world.account(entry.id));
  const roster = useRoster(world.roster(provider));
  if (!state || !roster.state) return null;
  const { tone, label } = standing(state, roster.state.active === entry.id);
  return (
    <Row className="items-start">
      <span className="flex h-5 items-center"><Dot tone={tone} label={label} /></span>
      <div className="flex w-56 shrink-0 flex-col">
        <span className="truncate text-sm font-medium">{entry.label}</span>
        <span className="truncate text-xs text-muted-foreground">{[entry.plan, label, entry.ends > 0 ? `ends ${dayOf(entry.ends)}` : ""].filter((part) => part !== "").join(" · ")}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
        {hasSession(provider) && <Meter label="5-hour" used={state.session}>{resetting(state.session, state.sessionReset, at)}</Meter>}
        <Meter label={longNamed(state.long < 0 ? Accounts.vendors[provider].longDays : state.longDays)} used={state.long}>{resetting(state.long, state.longReset, at)}</Meter>
      </div>
      <div className="flex shrink-0 gap-1">
        {state.login === "Lapsed" && <Button size="sm" disabled={acting.busy || signingIn} onClick={() => onAgain(entry)}>Sign in again</Button>}
        {roster.can({ type: "choose", id: entry.id, spent: !room(state) }) && <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.choose(entry.id))}>Make active</Button>}
        <Button variant="ghost" size="sm" disabled={acting.busy} aria-label={`Remove ${entry.label}`} onClick={() => onRemove(entry)}>Remove</Button>
      </div>
    </Row>
  );
}

function Roster({ entries, ...shared }: Shared & { entries: readonly AccountEntry[] }) {
  const { provider, at, acting } = shared;
  const { world } = useSloperator();
  const { state, can } = useRoster(world.roster(provider));
  if (!state) return null;
  const auto = `auto-${provider}`;
  const ran = entries.find((entry) => entry.id === state.active);
  const another = readyOthers(state) > 0;
  return (
    <section aria-label={named[provider]} className="flex flex-col gap-2">
      <header className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{named[provider]}</h2>
        <div className="flex items-center gap-2">
          <Checkbox id={auto} checked={state.auto} disabled={acting.busy} onCheckedChange={(on) => void acting.act(Accounts.setAuto(provider, on === true))} />
          <Label htmlFor={auto} className="text-xs text-muted-foreground">Switch automatically</Label>
        </div>
      </header>
      {state.asking && ran && (
        <Alert variant={another ? "warn" : "destructive"} className="flex flex-wrap items-center gap-3">
          <span className="font-medium">{ran.label} ran out.</span>
          <span>{another ? "Another account is ready" : "Nothing left"}</span>
          <Waiting id={ran.id} at={at} />
          <span className="ml-auto flex gap-2">
            {entries.map((entry) => <Offer key={entry.id} entry={entry} {...shared} />)}
            {can({ type: "dismiss" }) && <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.dismiss(provider))}>Wait</Button>}
          </span>
        </Alert>
      )}
      <ul>{entries.map((entry) => <AccountRow key={entry.id} entry={entry} {...shared} />)}</ul>
    </section>
  );
}

function SignInWaiting({ provider, signing }: { provider: Provider; signing: Acting }) {
  const asked = useDirectory((directory) => directory.pairing.vendor);
  const answering = useAct();
  const [code, setCode] = useState("");
  const send = async () => {
    await answering.act(Accounts.answer(code));
    setCode("");
  };
  return (
    <div className="flex flex-col gap-3 py-4 text-sm">
      <div className="flex items-center gap-3">
        <Spinner size="sm" label="Waiting for the sign-in" />
        <span>Sign in to {named[provider]} in your browser</span>
      </div>
      {asked.url !== "" && <Out href={asked.url} className="text-primary">Open the sign-in page</Out>}
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <Input aria-label="Code from the sign-in page" placeholder={asked.code || "Code, if the page gives one"} value={code} onChange={(event) => setCode(event.target.value)} className="font-mono" />
        <Button type="submit" variant="outline" disabled={answering.busy}>Send</Button>
      </form>
      <Failed tag={answering.failed} why={answering.why} />
      <Button variant="ghost" className="self-start" onClick={signing.cancel}>Cancel</Button>
    </div>
  );
}

export function AccountsScreen() {
  const accounts = useDirectory((directory) => directory.accounts);
  const at = useDirectory((directory) => directory.at);
  const acting = useAct();
  const signing = useAct();
  const [adding, setAdding] = useState(false);
  const [tried, setTried] = useState<Provider>("Claude");
  const [again, setAgain] = useState<AccountEntry | undefined>(undefined);
  const [removing, setRemoving] = useState<AccountEntry | undefined>(undefined);

  const signIn = async (provider: Provider, entry: AccountEntry | undefined) => {
    setTried(provider);
    setAgain(entry);
    setAdding(true);
    const done = entry ? await signing.act(Accounts.signInAgain(entry.id)) : await signing.act(Accounts.add(provider));
    if (done !== undefined) setAdding(false);
  };
  const close = (open: boolean) => {
    if (open) return;
    signing.cancel();
    setAdding(false);
    setAgain(undefined);
  };
  const remove = async (entry: AccountEntry) => {
    setRemoving(undefined);
    await acting.act(Accounts.remove(entry.id));
  };

  return (
    <Screen title="Accounts" actions={<Button onClick={() => { setAgain(undefined); setAdding(true); }}>Add account</Button>}>
      {accounts.length === 0 ? <EmptyState title="Add your first account" /> : Accounts.providers.map((provider) => {
        const entries = accounts.filter((entry) => entry.provider === provider);
        return entries.length === 0 ? null : <Roster key={provider} entries={entries} provider={provider} at={at} acting={acting} signingIn={signing.busy} onAgain={(entry) => void signIn(entry.provider, entry)} onRemove={setRemoving} />;
      })}
      <Failed tag={acting.failed} why={acting.why} />
      <Dialog open={adding} onOpenChange={close}>
        <DialogContent>
          <DialogTitle>{again ? `Sign in to ${again.label} again` : "Add an account"}</DialogTitle>
          {signing.busy ? <SignInWaiting provider={tried} signing={signing} /> : again ? (
            <Button className="my-2 self-start" onClick={() => void signIn(again.provider, again)}>Sign in again</Button>
          ) : (
            <div className="grid grid-cols-2 gap-2 py-2">
              {Accounts.providers.map((provider) => <Button key={provider} variant="outline" onClick={() => void signIn(provider, undefined)}>{named[provider]}</Button>)}
            </div>
          )}
          <Failed tag={signing.failed} why={signing.why} />
          {signing.failed === "NotInstalled" && <code className="rounded-md bg-muted px-3 py-2 font-mono text-xs select-all">{installs[Accounts.vendors[tried].program]}</code>}
        </DialogContent>
      </Dialog>
      <Dialog open={removing !== undefined} onOpenChange={(open) => { if (!open) setRemoving(undefined); }}>
        <DialogContent>
          <DialogTitle>Remove {removing?.label}?</DialogTitle>
          <p className="text-sm text-muted-foreground">It is signed out on this Mac and its sign-in is deleted.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(undefined)}>Keep</Button>
            <Button variant="destructive" onClick={() => { if (removing) void remove(removing); }}>Remove</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
