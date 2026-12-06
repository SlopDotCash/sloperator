import { Button, Checkbox, Input, Label, Skeleton } from "@repo/ui";
import { Suspense, use, useState } from "react";
import { type Found, edit, found } from "../engine.vibe";
import { Dot, Failed, Out, Row, Screen } from "./bits.tsx";
import { installs, releases, useAct, useDirectory, useSloperator } from "./here.ts";

function Clis({ asked }: { asked: Promise<Found> }) {
  const { clis, support } = use(asked);
  return (
    <>
      <ul aria-label="Command-line tools">
        {clis.map((cli) => (
          <Row key={cli.program} className="min-h-11 py-2">
            <Dot tone={cli.path === "" ? "Bad" : "Ok"} label={cli.path === "" ? "Not installed" : "Installed"} />
            <span className="w-16 shrink-0 font-mono text-sm">{cli.program}</span>
            {cli.path === "" ? <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-1.5 font-mono text-xs select-all">{installs[cli.program]}</code> : <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{cli.version === "" ? cli.path : `${cli.version} · ${cli.path}`}</span>}
          </Row>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Data is kept in <span className="font-mono select-all">{support}</span></p>
    </>
  );
}

export function SettingsScreen() {
  const { engine } = useSloperator();
  const client = useDirectory((directory) => directory.githubClient);
  const notify = useDirectory((directory) => directory.notify);
  const [draft, setDraft] = useState(client);
  const [asked, setAsked] = useState(() => engine.runPromise(found()));
  const { act, busy, failed, why } = useAct();
  return (
    <Screen title="Settings" actions={<Button variant="outline" size="sm" onClick={() => setAsked(engine.runPromise(found()))}>Look again</Button>}>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}><Clis asked={asked} /></Suspense>
      <div className="flex items-center gap-3">
        <Checkbox id="notify" checked={notify} onCheckedChange={(on) => { void act(edit((directory) => ({ ...directory, notify: on === true }))); }} />
        <Label htmlFor="notify">Notify me when something waits for me</Label>
      </div>
      <form className="flex max-w-md flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void act(edit((directory) => ({ ...directory, githubClient: draft.trim() }))); }}>
        <Label htmlFor="github-client">GitHub OAuth client ID</Label>
        <div className="flex gap-2">
          <Input id="github-client" value={draft} placeholder="Iv23…" onChange={(event) => setDraft(event.target.value)} />
          <Button type="submit" variant="outline" disabled={busy || draft.trim() === client}>Save</Button>
        </div>
        <p className="text-xs text-muted-foreground">Needed to sign in at github.com with a code: the client ID of a GitHub OAuth app with device flow on. No secret is used.</p>
      </form>
      <p className="text-xs text-muted-foreground"><Out href={releases}>Latest version</Out></p>
      <Failed tag={failed} why={why} />
    </Screen>
  );
}
