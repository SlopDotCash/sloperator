import { type Context, Effect, Exit, type ManagedRuntime, Stream } from "effect";
import { useCallback, useState, useSyncExternalStore } from "react";
import { createIncrementalStore } from "@repo/app";

interface Watched<S> {
  readonly changes: Stream.Stream<S>;
  get(): Effect.Effect<S>;
}

export function useStates<M, S>(scope: string, ids: readonly string[], cellOf: (id: string) => ManagedRuntime.ManagedRuntime<M, unknown>, tag: Context.Key<M, Watched<S>>): ReadonlyMap<string, S> {
  const [store] = useState(() => createIncrementalStore<string, S>());
  useSyncExternalStore(store.subscribeLifecycle, store.lifecycleSnapshot, store.lifecycleSnapshot);
  const idsKey = ids.join("\0");
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify, () => {
    const wanted = idsKey === "" ? [] : idsKey.split("\0");
    store.sync(
      scope,
      wanted.map((id) => ({ id, key: id })),
      (id) => {
        const runtime = cellOf(id);
        if (runtime.cachedContext === undefined) return undefined;
        const now = runtime.runSyncExit(Effect.flatMap(tag, (machine) => machine.get()));
        return Exit.isSuccess(now) ? now.value : undefined;
      },
      (id, onValue) => cellOf(id).runFork(Effect.andThen(Effect.yieldNow, Effect.flatMap(tag, (machine) => Stream.runForEach(machine.changes, (state) => Effect.sync(() => { onValue(state); }))))),
    );
  }), [store, scope, idsKey, cellOf, tag]);
  const getSnapshot = useCallback(() => store.snapshot(scope), [store, scope]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
