// spec/app/index.md, "Story: Say hello"
import { Alert, Button, Input } from "@repo/ui";
import { Cause, Exit, type ManagedRuntime } from "effect";
import { useRef, useState } from "react";
import type { Greeted, Machine } from "../gen/app.effect.vibe";
import { useMachine } from "../gen/app.react.ts";
import { typed } from "./greeter.vibe";
import { greeting } from "./greeting.ts";
import { linkTo } from "./link.ts";

export interface AppProps {
  /** Provides the greeter: `greeter` of greeter.vibe over a store. */
  runtime: ManagedRuntime.ManagedRuntime<Machine, unknown>;
  /** What greeting the name that the page's link carries did (link.ts), sent once when the page opened; none without one. */
  greeted?: Exit.Exit<Greeted, unknown>;
}

/**
 * The greeter: Greet is offered exactly when the rules allow greeting the name typed, and each greeting, the one a
 * link gave included, is said to a screen reader as the spec's `out` says it.
 * @model spec/app/index.md
 */
export function App({ runtime, greeted }: AppProps) {
  const { state, cause, can } = useMachine(runtime);
  const [name, setName] = useState("");
  /** What the last event did: what the rules had the page say, or why it failed. */
  const [last, setLast] = useState(greeted);
  const [announcementId, setAnnouncementId] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);

  if (cause) return <Alert variant="destructive" className="m-6">Cannot read the saved greeter</Alert>;
  if (!state) return null;

  const submit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const exit = await runtime.runPromiseExit(typed({ type: "greet", name }));
      setLast(exit);
      setAnnouncementId((id) => id + 1);
      if (Exit.isFailure(exit)) return;
      setName("");
      nameRef.current?.focus();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">{greeting(state)}</h1>
      {state.count > 0 && <a className="text-sm text-muted-foreground underline" href={linkTo(state.name)}>Link that greets {state.name}</a>}
      <output aria-label="Greetings" className="text-5xl font-semibold tabular-nums">{state.count}</output>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <Input ref={nameRef} aria-label="Name" value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={submitting || !can({ type: "greet", name }, "Typed")}>Greet</Button>
      </form>
      <p role="status" className="sr-only">
        {last && Exit.isSuccess(last) && <span key={announcementId}>{last.value.out.map((hello) => `Hello, ${hello.to}!`).join(" ")}</span>}
      </p>
      {last && Exit.isFailure(last) && Cause.hasDies(last.cause) && <Alert variant="destructive">Not saved</Alert>}
    </main>
  );
}
