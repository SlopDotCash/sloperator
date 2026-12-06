// spec/app/github/index.md, "Story: Add a GitHub account"; spec/app/github/index.md, "Story: Switch the active GitHub account"
import { Button, Dialog, DialogContent, DialogTitle, EmptyState, Input, Label } from "@repo/ui";
import { useState } from "react";
import { useMachine } from "../../gen/app__github.react.ts";
import { edit } from "../engine.vibe";
import * as GitHub from "../github.vibe";
import { Dot, Failed, Out, Row, Screen } from "./bits.tsx";
import { useAct, useDirectory, useSloperator } from "./here.ts";

export function GitHubScreen() {
  const { world } = useSloperator();
  const { state, can } = useMachine(world.github);
  const accounts = useDirectory((directory) => directory.github);
  const pairing = useDirectory((directory) => directory.pairing.github);
  const client = useDirectory((directory) => directory.githubClient);
  const { act, busy, failed, why, cancel } = useAct();
  const [adding, setAdding] = useState(false);
  const [onThisMac, setOnThisMac] = useState<readonly string[]>([]);
  const [draft, setDraft] = useState("");
  if (!state) return null;

  const open = async (next: boolean) => {
    setAdding(next);
    if (next) setOnThisMac((await act(GitHub.onThisMac())) ?? []);
    else if (busy) cancel();
    else if (can({ type: "abandonSignIn" })) await act(GitHub.abandonSignIn());
  };
  const finish = async (program: Parameters<typeof act>[0]) => {
    await act(program);
    setAdding(false);
  };

  return (
    <Screen title="GitHub" actions={<Button onClick={() => void open(true)}>Add account</Button>}>
      {accounts.length === 0 ? <EmptyState title="No GitHub account yet" /> : (
        <ul>
          {accounts.map(({ handle, name }) => (
            <Row key={handle}>
              <Dot tone={handle === state.active ? "Ok" : "Idle"} label={handle === state.active ? "Active" : "Not active"} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{handle}</span>
                <span className="truncate text-xs text-muted-foreground">{name}</span>
              </div>
              {can({ type: "choose", handle }) && <Button variant="outline" size="sm" disabled={busy} onClick={() => void act(GitHub.choose(handle))}>Make active</Button>}
              <Button variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${handle}`} onClick={() => void act(GitHub.remove(handle))}>Remove</Button>
            </Row>
          ))}
        </ul>
      )}
      <Failed tag={failed} why={why} />
      <Dialog open={adding} onOpenChange={(next) => void open(next)}>
        <DialogContent>
          <DialogTitle>Add a GitHub account</DialogTitle>
          {state.signingIn && pairing.code ? (
            <div className="flex flex-col items-center gap-3 py-4">
              <output aria-label="Code to enter at GitHub" className="font-mono text-3xl font-semibold tracking-widest">{pairing.code}</output>
              <Out className="text-sm text-primary" href={pairing.url}>{pairing.url}</Out>
              <Button variant="outline" onClick={() => void open(false)}>Cancel</Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 py-2">
              {onThisMac.map((handle) => (
                <Button key={handle} variant="outline" disabled={busy || !can({ type: "startSignIn" })} onClick={() => void finish(GitHub.takeFromThisMac(handle))}>Use {handle} from gh</Button>
              ))}
              {client === "" ? (
                <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); void act(edit((directory) => ({ ...directory, githubClient: draft.trim() }))); }}>
                  <Label htmlFor="github-client-here">GitHub OAuth client ID, to sign in at github.com</Label>
                  <div className="flex gap-2">
                    <Input id="github-client-here" value={draft} placeholder="Iv23…" onChange={(event) => setDraft(event.target.value)} />
                    <Button type="submit" variant="outline" disabled={busy || draft.trim() === ""}>Save</Button>
                  </div>
                </form>
              ) : (
                <Button disabled={busy || !can({ type: "startSignIn" })} onClick={() => void finish(GitHub.signIn())}>Sign in at github.com</Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Screen>
  );
}
