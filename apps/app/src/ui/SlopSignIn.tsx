// spec/app/slop/index.md, "Story: Sign in to slop.cash"
import { Button } from "@repo/ui";
import { useMachine } from "../../gen/app__slop.react.ts";
import { mayWrite } from "../../gen/app__slop.ts";
import * as Slop from "../slop.vibe";
import * as Traces from "../traces.vibe";
import { Dot, Failed, Out } from "./bits.tsx";
import { useAct, useDirectory, useSloperator } from "./here.ts";

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function SlopSignIn() {
  const { world } = useSloperator();
  const { state, can } = useMachine(world.slop);
  const page = useDirectory((directory) => directory.pairing.slop.url);
  const at = useDirectory((directory) => directory.at);
  const { act, busy, failed, why, cancel } = useAct();
  if (!state) return null;
  const granted = mayWrite(state, at);
  const asking = state.link === "Asking";
  return (
    <div className="flex items-center gap-3 text-sm">
      <Dot tone={granted ? "Ok" : asking ? "Live" : "Idle"} label={granted ? "slop.cash approved" : asking ? "Waiting for your approval on slop.cash" : "slop.cash not approved"} />
      {granted && <span aria-label="Time left on slop.cash" className="text-muted-foreground tabular-nums">{clock(state.until - at)}</span>}
      {asking && page !== "" && <Out className="text-primary" href={page}>Open slop.cash</Out>}
      {asking && <Button variant="ghost" size="sm" onClick={() => { cancel(); void act(Slop.giveUp()); }}>Cancel</Button>}
      {!granted && !asking && <Button variant="outline" size="sm" disabled={busy || !(can({ type: "ask" }) || can({ type: "expire", at }))} onClick={() => void act(Traces.approve())}>Approve on slop.cash</Button>}
      <Failed tag={failed} why={why} />
    </div>
  );
}
