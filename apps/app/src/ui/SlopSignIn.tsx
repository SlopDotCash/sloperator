// spec/app/slop/index.md, "Story: Sign in to slop.cash"
import { Button, Spinner } from "@repo/ui";
import { useMachine } from "../../gen/app__slop.react.ts";
import { mayWrite } from "../../gen/app__slop.ts";
import * as Slop from "../slop.vibe";
import * as Traces from "../traces.vibe";
import { Dot, Failed, Out } from "./bits.tsx";
import { useAct, useDirectory, useSloperator } from "./here.ts";

const countdown = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function SlopSignIn({ waitingCount = 0 }: { waitingCount?: number }) {
  const { world } = useSloperator();
  const { state, can } = useMachine(world.slop);
  const page = useDirectory((directory) => directory.pairing.slop.url);
  const at = useDirectory((directory) => directory.at);
  const { act, busy, failed, why, cancel } = useAct();
  if (!state) return null;
  const granted = mayWrite(state, at);
  const asking = state.link === "Asking";
  if (waitingCount === 0 && !asking) return null;
  const waitingLabel = waitingCount === 1 ? "1 trace waiting for upload" : `${waitingCount} traces waiting for upload`;
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2 text-sm">
      <Dot tone={granted ? "Ok" : asking ? "Live" : "Warn"} label={granted ? "slop.cash approved" : asking ? "Waiting for your approval on slop.cash" : waitingLabel} />
      {granted && (
        <span
          aria-label="Time left on slop.cash"
          className="rounded-md border border-border-strong bg-surface-well px-2 py-0.5 font-mono text-xs font-medium text-foreground tabular-nums"
        >
          {countdown(state.until - at)}
        </span>
      )}
      {asking && <Spinner size="sm" label="Waiting for approval on slop.cash" />}
      {asking && page !== "" && (
        <Out
          className="rounded-md border border-border-strong bg-surface-well px-2.5 py-1 font-mono text-xs font-bold text-primary no-underline hover:border-primary hover:text-primary-hover"
          href={page}
        >
          Open slop.cash
        </Out>
      )}
      {asking && page === "" && (
        <span className="rounded-md border border-border-strong bg-surface-well px-2 py-0.5 font-mono text-xs text-muted-foreground">
          Waiting for approval on slop.cash
        </span>
      )}
      {asking && <Button variant="ghost" size="sm" onClick={() => { cancel(); void act(Slop.giveUp()); }}>Cancel</Button>}
      {!granted && !asking && waitingCount > 0 && (
        <>
          <span className="text-xs text-muted-foreground">{waitingLabel}</span>
          <Button variant="primary" size="sm" disabled={busy || !(can({ type: "ask" }) || can({ type: "expire", at }))} onClick={() => void act(Traces.approve())}>
            Approve on slop.cash
          </Button>
        </>
      )}
      <Failed tag={failed} why={why} />
    </div>
  );
}
