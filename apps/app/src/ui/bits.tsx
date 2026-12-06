import { cn } from "@repo/ui";
import type { ComponentProps, ReactNode } from "react";

export type Tone = "Ok" | "Warn" | "Bad" | "Idle" | "Live";

const toneClass: Record<Tone, string> = {
  Ok: "bg-ok",
  Warn: "bg-warn",
  Bad: "bg-destructive",
  Idle: "bg-muted-foreground/40",
  Live: "animate-pulse bg-primary",
};

export interface DotProps {
  label: string;
  tone: Tone;
}

export function Dot({ label, tone }: DotProps) {
  return <span role="img" aria-label={label} title={label} className={cn("inline-block size-2 shrink-0 rounded-full", toneClass[tone])} />;
}

export interface MeterProps {
  label: string;
  used: number;
  children?: ReactNode;
}

export function Meter({ label, used, children }: MeterProps) {
  const known = used >= 0;
  const spent = Math.min(100, Math.max(0, used));
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="w-12 shrink-0">{label}</span>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? spent : undefined} aria-valuetext={known ? `${spent}% used` : "not read yet"} className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", spent >= 100 ? "bg-destructive" : spent >= 80 ? "bg-warn" : "bg-primary")} style={{ width: `${known ? spent : 0}%` }} />
      </div>
      <span className="w-10 shrink-0 text-right text-foreground tabular-nums">{known ? `${spent}%` : "–"}</span>
      {children ? <span className="w-28 shrink-0 text-right tabular-nums">{children}</span> : null}
    </div>
  );
}

export type ScreenProps = Omit<ComponentProps<"section">, "title"> & {
  title: string;
  actions?: ReactNode;
};

export function Screen({ title, actions, className, children, ...props }: ScreenProps) {
  return (
    <section aria-label={title} className={cn("mx-auto flex w-full max-w-4xl flex-col gap-6 p-8", className)} {...props}>
      <header className="flex h-9 items-center justify-between gap-4">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        <div className="flex items-center gap-2">{actions}</div>
      </header>
      {children}
    </section>
  );
}

export type RowProps = ComponentProps<"li">;

export function Row({ className, ...props }: RowProps) {
  return <li className={cn("flex min-h-14 items-center gap-4 border-b border-border px-1 py-3 last:border-b-0", className)} {...props} />;
}

const failures: Record<string, string> = {
  Rejected: "Not possible right now",
  HostFailed: "Could not reach it",
  SignInFailed: "Sign-in did not finish",
  GitHubRefused: "GitHub refused",
  NoSuchAccount: "That account is gone",
  NoBox: "No box could be started",
  BoatRefused: "boat.dev refused",
  GitFailed: "git refused",
  Unreadable: "GitHub answered something unreadable",
  NoSuchProject: "That project is gone",
  NotInstalled: "That CLI is not installed",
  NoAccount: "No account signed in",
  OutOfUsage: "Every account is out of usage",
  AgentFailed: "The agent stopped",
  SlopSignInFailed: "slop.cash approval did not finish",
  SlopRefused: "slop.cash refused",
  NotSignedIn: "Approve on slop.cash first",
  NoSuchTrace: "That trace is gone",
  StaysOnThisMac: "That trace stays on this Mac",
  NotWaiting: "That trace is not waiting",
};

export interface FailedProps {
  tag: string;
}

export function Failed({ tag }: FailedProps) {
  return tag ? <p role="alert" className="text-sm text-destructive">{failures[tag] ?? "That did not work"}</p> : null;
}
