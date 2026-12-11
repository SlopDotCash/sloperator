import { useSyncExternalStore } from "react";

export const views = ["Accounts", "Maintainer", "Contributor"] as const;
export type View = (typeof views)[number];

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

function isDemoLocation(): boolean {
  const { pathname, search } = window.location;
  return pathname === "/demo" || pathname.startsWith("/demo/") || new URLSearchParams(search).get("demo") === "1";
}

export function navigateTo(path: string): void {
  if (window.location.pathname + window.location.search === path) return;
  window.history.pushState(null, "", path);
  notify();
}

export function useIsDemoRoute(): boolean {
  return useSyncExternalStore(subscribe, isDemoLocation, () => false);
}
