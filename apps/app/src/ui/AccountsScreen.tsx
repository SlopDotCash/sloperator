// spec/app/accounts/index.md, "Story: See what is left on each account"; spec/app/accounts/index.md, "Story: Stay signed in"; spec/app/accounts/roster.md, "Story: Switch the active account"; spec/app/accounts/roster.md, "Story: Keep working when an account runs out"
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, EmptyState, Label, Spinner } from "@repo/ui";
import { useState } from "react";
import { useMachine as useAccount } from "../../gen/app__accounts.react.ts";
import { type Account, full, hasSession, room } from "../../gen/app__accounts.ts";
import { useMachine as useRoster } from "../../gen/app__accounts__roster.react.ts";
import { readyOthers } from "../../gen/app__accounts__roster.ts";
import * as Accounts from "../accounts.vibe";
import type { AccountEntry, Provider } from "../world.ts";
import { Dot, Failed, Meter, Row, Screen, type Tone } from "./bits.tsx";
import { type Acting, useAct, useDirectory, useSloperator } from "./here.ts";

const named: Record<Provider, string> = { Claude: "Claude", ChatGPT: "ChatGPT", Grok: "Grok Build", Gemini: "Gemini" };
const installs: Record<Provider, string> = {
  Claude: "npm install -g @anthropic-ai/claude-code",
  ChatGPT: "npm install -g @openai/codex",
  Grok: "curl -fsSL https://x.ai/cli/install.sh | bash",
  Gemini: "npm install -g @google/gemini-cli",
};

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

function AccountRow({ entry, provider, at, acting }: Shared & { entry: AccountEntry }) {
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
        {state.login === "Lapsed" && <Button size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.signInAgain(entry.id))}>Sign in again</Button>}
        {roster.can({ type: "choose", id: entry.id, spent: !room(state) }) && <Button variant="outline" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.choose(entry.id))}>Make active</Button>}
        <Button variant="ghost" size="sm" disabled={acting.busy} aria-label={`Remove ${entry.label}`} onClick={() => void acting.act(Accounts.remove(entry.id))}>Remove</Button>
      </div>
    </Row>
  );
}

function Roster({ entries, provider, at, acting }: Shared & { entries: readonly AccountEntry[] }) {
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
            {entries.map((entry) => <Offer key={entry.id} entry={entry} provider={provider} at={at} acting={acting} />)}
            {can({ type: "dismiss" }) && <Button variant="ghost" size="sm" disabled={acting.busy} onClick={() => void acting.act(Accounts.dismiss(provider))}>Wait</Button>}
          </span>
        </Alert>
      )}
      <ul>{entries.map((entry) => <AccountRow key={entry.id} entry={entry} provider={provider} at={at} acting={acting} />)}</ul>
    </section>
  );
}

export function AccountsScreen() {
  const accounts = useDirectory((directory) => directory.accounts);
  const at = useDirectory((directory) => directory.at);
  const acting = useAct();
  const signing = useAct();
  const [adding, setAdding] = useState(false);
  const [tried, setTried] = useState<Provider>("Claude");

  const add = async (provider: Provider) => {
    setTried(provider);
    if (await signing.act(Accounts.add(provider))) setAdding(false);
  };

  return (
    <Screen title="Accounts" actions={<Button onClick={() => setAdding(true)}>Add account</Button>}>
      {accounts.length === 0 ? <EmptyState title="Add your first account" /> : Accounts.providers.map((provider) => {
        const entries = accounts.filter((entry) => entry.provider === provider);
        return entries.length === 0 ? null : <Roster key={provider} entries={entries} provider={provider} at={at} acting={acting} />;
      })}
      <Failed tag={acting.failed} />
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent>
          <DialogTitle>Add an account</DialogTitle>
          {signing.busy ? (
            <div className="flex items-center gap-3 py-6 text-sm">
              <Spinner size="sm" label="Waiting for the sign-in" />
              <span>Sign in to {named[tried]} in your browser</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 py-2">
              {Accounts.providers.map((provider) => <Button key={provider} variant="outline" onClick={() => void add(provider)}>{named[provider]}</Button>)}
            </div>
          )}
          <Failed tag={signing.failed} />
          {signing.failed === "NotInstalled" && <code className="rounded-md bg-muted px-3 py-2 font-mono text-xs select-all">{installs[tried]}</code>}
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
