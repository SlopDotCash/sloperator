// spec/app/boat/index.md, "Story: Connect boat.dev"; spec/app/boat/index.md, "Story: Give each job a machine that fits it"; spec/app/boat/box.md, "Story: Run a job off my Mac"
import { Button, EmptyState, Spinner, cn } from "@repo/ui";
import { useMachine as useLink } from "../../gen/app__boat.react.ts";
import { type Size, memoryOf, milliDollarsPerHourOf } from "../../gen/app__boat.ts";
import { useMachine as useBox } from "../../gen/app__boat__box.react.ts";
import { type Phase, costCents, idleLimit } from "../../gen/app__boat__box.ts";
import * as Boat from "../boat.vibe";
import type { BoxEntry } from "../world.ts";
import { Dot, Failed, Out, Row, Screen, type Tone } from "./bits.tsx";
import { type Acting, installs, useAct, useDirectory, useSloperator } from "./here.ts";

const sizes: readonly Size[] = ["Small", "Standard", "Large", "XLarge"];
const phases: Record<Phase, { tone: Tone; label: string }> = {
  NoBox: { tone: "Idle", label: "Stopped" },
  Starting: { tone: "Live", label: "Starting" },
  Idle: { tone: "Ok", label: "Idle" },
  Busy: { tone: "Live", label: "Busy" },
  Stopping: { tone: "Warn", label: "Stopping" },
};
const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const hourly = (size: Size) => `$${(milliDollarsPerHourOf(size) / 1000).toFixed(3)}/h`;

function lasting(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : minutes > 0 ? `${minutes}m` : `${seconds}s`;
}

function BoxRow({ entry, acting }: { entry: BoxEntry; acting: Acting }) {
  const { world } = useSloperator();
  const { state, can } = useBox(world.box(entry.id));
  if (!state) return null;
  const { tone, label } = phases[state.phase];
  return (
    <Row>
      <Dot tone={tone} label={label} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{entry.id}</span>
        <span className="truncate text-xs text-muted-foreground">{[label, `${state.size} ${memoryOf(state.size)} GB`, state.failedStart ? "last start failed" : ""].filter((part) => part !== "").join(" · ")}</span>
      </div>
      {state.phase === "Idle" && (
        <div role="meter" aria-label="Idle time before it stops" aria-valuemin={0} aria-valuemax={idleLimit} aria-valuenow={Math.min(idleLimit, state.idleFor)} aria-valuetext={`idle ${lasting(state.idleFor)}`} title={`Idle ${lasting(state.idleFor)}`} className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-warn" style={{ width: `${Math.min(100, (state.idleFor / idleLimit) * 100)}%` }} />
        </div>
      )}
      <span aria-label="Up time" className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{lasting(state.upFor)}</span>
      <span aria-label="Cost so far" className="w-14 shrink-0 text-right text-sm font-medium tabular-nums">{dollars(costCents(state))}</span>
      <span className="flex w-16 shrink-0 justify-end">
        {can({ type: "stop" }) && <Button variant="outline" size="sm" disabled={acting.busy} aria-label={`Stop the box of ${entry.id}`} onClick={() => void acting.act(Boat.stopBox(entry.id))}>Stop</Button>}
      </span>
    </Row>
  );
}

export function ContainersScreen() {
  const { world } = useSloperator();
  const { state, can } = useLink(world.boat);
  const boat = useDirectory((directory) => directory.boat);
  const pairing = useDirectory((directory) => directory.pairing.boat);
  const boxes = useDirectory((directory) => directory.boxes);
  const acting = useAct();
  const signing = useAct();
  if (!state) return null;
  const signedIn = state.link === "SignedIn";

  return (
    <Screen
      title="Containers"
      actions={
        <>
          {signedIn && <span className="text-sm text-muted-foreground">{boat.who}</span>}
          {state.link === "SigningIn" && <Spinner size="sm" label="Waiting for the boat.dev sign-in" />}
          {can({ type: "startSignIn" }) && <Button disabled={signing.busy} onClick={() => void signing.act(Boat.signIn())}>Connect boat.dev</Button>}
          {can({ type: "abandonSignIn" }) && <Button variant="outline" onClick={() => void acting.act(Boat.abandonSignIn())}>Cancel</Button>}
          {can({ type: "signOut" }) && <Button variant="ghost" disabled={acting.busy} onClick={() => void acting.act(Boat.signOut())}>Sign out</Button>}
        </>
      }
    >
      {boat.missing && <code className="rounded-md bg-muted px-3 py-2 font-mono text-xs select-all">{installs.boat}</code>}
      <Failed tag={signing.failed || acting.failed} why={signing.failed ? signing.why : acting.why} />
      {state.link === "SigningIn" && pairing.url !== "" ? (
        <div className="flex flex-col items-start gap-2 rounded-md border border-border px-4 py-3">
          <span className="text-sm text-muted-foreground">Type this code on boat.dev</span>
          {pairing.code !== "" && <code aria-label="Sign-in code" className="font-mono text-2xl font-semibold tracking-widest select-all">{pairing.code}</code>}
          <Out href={pairing.url} className="text-sm">Open the sign-in page</Out>
        </div>
      ) : !signedIn ? <EmptyState title="Connect boat.dev to run work off this Mac" /> : (
        <>
          <ul aria-label="Machine sizes" className="grid grid-cols-4 gap-3">
            {sizes.map((size) => {
              const refused = boat.refused.includes(size);
              return (
                <li key={size} aria-label={`${size}${refused ? ", not in your plan" : ""}`} className={cn("flex flex-col rounded-md border border-border px-3 py-2", refused && "opacity-50")}>
                  <span className="text-xs text-muted-foreground">{size}</span>
                  <span className="text-lg font-semibold tabular-nums">{memoryOf(size)} GB</span>
                  <span className={cn("text-xs text-muted-foreground tabular-nums", refused && "line-through")}>{hourly(size)}</span>
                </li>
              );
            })}
          </ul>
          {boxes.length === 0 ? <EmptyState title="No boxes yet" /> : <ul aria-label="Boxes">{boxes.map((entry) => <BoxRow key={entry.id} entry={entry} acting={acting} />)}</ul>}
        </>
      )}
    </Screen>
  );
}
