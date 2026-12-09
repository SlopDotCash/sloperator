import { Alert, Button, cn } from "@repo/ui";
import { Component, type ComponentProps, type ReactNode } from "react";
import { opened } from "../engine.vibe";
import { useSloperator } from "./here.ts";

export type Tone = "Ok" | "Warn" | "Bad" | "Idle" | "Live" | "Info";

const toneClass: Record<Tone, string> = {
  Ok: "bg-ok",
  Warn: "bg-warn",
  Bad: "bg-destructive",
  Info: "bg-info",
  Idle: "bg-faint",
  Live: "animate-pulse bg-primary motion-reduce:animate-none",
};

export type TipSide = "top" | "bottom";
export type TipAlign = "start" | "center" | "end";

export interface TipProps {
  text: string;
  side?: TipSide;
  align?: TipAlign;
  className?: string;
  children: ReactNode;
}

export function Tip({ text, side = "top", align = "center", className, children }: TipProps) {
  if (text === "") return <>{children}</>;
  return (
    <span className={cn("group/tip relative inline-flex items-center", className)}>
      {children}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none invisible absolute z-50 w-max max-w-72 rounded-md border border-border-strong bg-popover px-2.5 py-1.5 text-left font-sans text-xs leading-snug font-medium wrap-break-word whitespace-normal text-popover-foreground opacity-0 shadow-dropdown transition-opacity duration-fast ease-standard group-focus-within/tip:visible group-focus-within/tip:opacity-100 group-hover/tip:visible group-hover/tip:opacity-100",
          side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5",
          align === "start" ? "left-0" : align === "end" ? "right-0" : "left-1/2 -translate-x-1/2",
        )}
      >
        {text}
      </span>
    </span>
  );
}

export interface DotProps {
  label: string;
  tone: Tone;
  tip?: string;
  side?: TipSide;
  align?: TipAlign;
}

export function Dot({ label, tone, tip, side = "top", align = "start" }: DotProps) {
  return (
    <Tip text={tip ?? label} side={side} align={align} className="shrink-0">
      <span role="img" aria-label={label} className={cn("inline-block size-2 shrink-0 rounded-full", toneClass[tone])} />
    </Tip>
  );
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
    <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
      <span className="w-14 shrink-0 font-mono font-medium text-muted-foreground">{label}</span>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ? spent : undefined}
        aria-valuetext={known ? `${spent}% used` : "not read yet"}
        className="h-2 min-w-14 flex-1 overflow-hidden rounded-full bg-surface-raised"
      >
        <div
          className={cn("h-full rounded-full transition-all duration-fast ease-standard", spent >= 100 ? "bg-destructive" : spent >= 80 ? "bg-warn" : "bg-primary")}
          style={{ width: `${known ? spent : 0}%` }}
        />
      </div>
      <span className="w-9 shrink-0 text-right font-mono font-bold text-foreground tabular-nums">{known ? `${spent}%` : "–"}</span>
      {children ? <span className="w-28 shrink-0 text-right font-mono whitespace-nowrap tabular-nums empty:hidden">{children}</span> : null}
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
      <header className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border pb-4">
        <h1 className="font-display text-2xl leading-tight font-extrabold tracking-tight text-foreground uppercase">{title}</h1>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export type RowProps = ComponentProps<"li">;

export function Row({ className, ...props }: RowProps) {
  return (
    <li
      className={cn(
        "flex min-h-14 items-center gap-4 border-b border-border px-2 py-3 transition-colors duration-fast ease-standard last:border-b-0 hover:bg-foreground/3",
        className,
      )}
      {...props}
    />
  );
}

export type OutProps = Omit<ComponentProps<"a">, "href" | "target" | "rel"> & {
  href: string;
};

export function Out({ href, className, onClick, ...props }: OutProps) {
  const { engine, simulated } = useSloperator();
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(
        "rounded-sm font-medium text-foreground underline decoration-primary decoration-2 underline-offset-4 transition-colors duration-fast ease-standard outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      onClick={(event) => {
        onClick?.(event);
        if (href === "") {
          event.preventDefault();
          return;
        }
        if (simulated) return;
        event.preventDefault();
        engine.runFork(opened(href));
      }}
      {...props}
    />
  );
}

const failures: Record<string, string> = {
  NoGitHub: "No GitHub account is signed in",
  CannotConfine: "This subscription cannot be kept inside a container, so outside code was not run",
  Missing: "A command-line tool this needs is not installed",
  TimedOut: "It took too long and was stopped",
  Offline: "The network is unreachable",
  Unexpected: "Something went wrong inside Sloperator",
  Rejected: "Not possible right now",
  HostFailed: "This Mac could not do that",
  SignInFailed: "Sign-in did not finish",
  GitHubRefused: "GitHub refused",
  NoSuchAccount: "That account is gone",
  AccountBusy: "That account is currently running a job",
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
  Held: "Held right now",
  NotAnEvent: "That action could not be read",
  NotAState: "Stored state could not be read",
  Slow: "That step took too long and was stopped",
  ModelUnavailable: "That model is not offered by this plan",
};

export interface FailedProps {
  tag: string;
  why?: string;
}

export function Failed({ tag, why = "" }: FailedProps) {
  if (tag === "") return null;
  const known = failures[tag];
  return (
    <div role="alert" className="flex flex-col gap-1 rounded-md border border-destructive/45 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <p className="font-semibold">{known ?? (why === "" ? "That did not work" : why)}</p>
      {known !== undefined && why !== "" ? <p className="font-mono text-xs wrap-break-word text-muted-foreground">{why}</p> : null}
    </div>
  );
}

export interface BoundaryProps {
  label?: string;
  onRetry?: () => void;
  children: ReactNode;
}

interface BoundaryState {
  error: string;
}

export class Boundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: "" };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error.message : "Something went wrong" };
  }

  override render() {
    if (this.state.error === "") return this.props.children;
    return (
      <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="font-semibold">{this.props.label ?? "Could not load this view"}</span>
          <span className="font-mono text-xs text-muted-foreground">{this.state.error}</span>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            this.setState({ error: "" });
            this.props.onRetry?.();
          }}
        >
          Try again
        </Button>
      </Alert>
    );
  }
}
