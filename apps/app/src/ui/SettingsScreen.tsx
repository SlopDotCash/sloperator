import { Button, Input, Label } from "@repo/ui";
import { useState } from "react";
import { edit } from "../engine.vibe";
import { Failed, Screen } from "./bits.tsx";
import { useAct, useDirectory, useSloperator } from "./here.ts";

export function SettingsScreen() {
  const { simulated } = useSloperator();
  const client = useDirectory((directory) => directory.githubClient);
  const [draft, setDraft] = useState(client);
  const { act, busy, failed } = useAct();
  return (
    <Screen title="Settings">
      <form className="flex max-w-md flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void act(edit((directory) => ({ ...directory, githubClient: draft.trim() }))); }}>
        <Label htmlFor="github-client">GitHub OAuth client ID</Label>
        <div className="flex gap-2">
          <Input id="github-client" value={draft} placeholder="Iv23…" onChange={(event) => setDraft(event.target.value)} />
          <Button type="submit" variant="outline" disabled={busy || draft.trim() === client}>Save</Button>
        </div>
      </form>
      {simulated && <p className="text-sm text-muted-foreground">Simulated accounts, repositories and containers. Nothing here leaves the browser.</p>}
      <Failed tag={failed} />
    </Screen>
  );
}
