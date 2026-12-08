import { Button, Card, CardTitle } from "@repo/ui";
import {
  ArrowUpRight,
  Box,
  Download,
  FileLock2,
  GitBranch,
  GitPullRequest,
  KeyRound,
  Lock,
  Play,
  ShieldCheck,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import { appVersion, dmgDownload, releases, repoUrl, slopCashUrl } from "./here.ts";
import { SlopMark, SlopWordmark } from "./SlopMark.tsx";

interface FeatureItem {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly detail: string;
  readonly badge: string;
}

const features: readonly FeatureItem[] = [
  {
    icon: KeyRound,
    title: "AI subscription failover",
    badge: "4 providers",
    detail: "Hold multiple Claude, ChatGPT, Grok Build, and Antigravity (Google) accounts—using your existing local CLI sign-ins or isolated directories. Track 5-hour and long windows with live reset countdowns and switch automatically before limits stall work.",
  },
  {
    icon: GitBranch,
    title: "Multi-account GitHub",
    badge: "Keychain",
    detail: "Connect personal and work GitHub accounts via OAuth or import from gh. Each followed repository keeps its own GitHub identity, and tokens stay strictly in macOS Keychain.",
  },
  {
    icon: Box,
    title: "boat.dev containers",
    badge: "4 GB – 32 GB",
    detail: "Run repository installs, test suites, and outside pull requests inside right-sized Linux boxes instead of your Mac. Idle containers auto-stop after 10 minutes with live uptime and cost tracking.",
  },
  {
    icon: ShieldCheck,
    title: "Auto-maintainer",
    badge: "PR & CI loops",
    detail: "Follow repositories you maintain to review pull requests against AGENTS.md and CONTRIBUTING.md, push bounded fixes, repair failing CI on watched branches, and merge only verified approved commits.",
  },
  {
    icon: GitPullRequest,
    title: "Auto-contributor",
    badge: "slop.cash",
    detail: "Turn idle subscription allowance into contributions on top-funded slop.cash pools. Inventories gaps, issues, and reviews without duplicating others, and proves every change before submitting.",
  },
  {
    icon: FileLock2,
    title: "Private scrubbed traces",
    badge: "2× Points",
    detail: "Every run records locally and scrubs credentials, environment values, and paths outside the repo on your Mac first. Qualifying contribution traces double your pull request Points—nothing is sold.",
  },
];

const securityPoints: readonly { readonly title: string; readonly detail: string }[] = [
  {
    title: "Vendor sign-in only",
    detail: "Each subscription authenticates with its unmodified vendor CLI using your existing local profile or its own home directory (CLAUDE_CONFIG_DIR, CODEX_HOME, GROK_HOME, HOME for agy). Sloperator never reads or relays provider tokens.",
  },
  {
    title: "Container confinement by default",
    detail: "Code from outside contributors runs in an isolated boat.dev container—never on your Mac unless you explicitly opt in for that repository.",
  },
  {
    title: "The agent proposes; Sloperator disposes",
    detail: "Review and fix agents never hold merge authority. Guarded files like AGENTS.md, CONTRIBUTING.md, and GitHub workflows follow your project policy (insiders only by default, with outsiders held for you).",
  },
  {
    title: "Local scrubbing before upload",
    detail: "Traces are cleaned of secrets on your Mac before leaving and only uploaded when enabled and approved on slop.cash. Maintainer traces always stay local.",
  },
];

const coreClis = ["claude", "codex", "grok", "agy", "git"] as const;
const optionalClis = ["gh", "boat"] as const;

export interface LandingPageProps {
  onTryDemo: () => void;
}

function LandingHeader({ onTryDemo }: LandingPageProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
        <div className="flex items-center gap-2.5">
          <SlopMark size={28} />
          <SlopWordmark />
          <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-xs font-medium text-muted-foreground tabular-nums">
            v{appVersion}
          </span>
        </div>
        <nav aria-label="Primary" className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
          <a href="#features" className="rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Features
          </a>
          <a href="#security" className="rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Security
          </a>
          <a href={releases} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Releases
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <a href={repoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            GitHub
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onTryDemo}>
            Try demo
          </Button>
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <a href={dmgDownload} target="_blank" rel="noreferrer">
              <Download size={15} aria-hidden="true" />
              Download
            </a>
          </Button>
        </div>
      </div>
    </header>
  );
}

function HeroSection({ onTryDemo }: LandingPageProps) {
  return (
    <section className="mx-auto flex max-w-6xl flex-col items-center px-5 pt-14 pb-12 text-center sm:px-8 sm:pt-20 sm:pb-16">
      <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border-strong bg-card px-3.5 py-1.5 font-mono text-xs text-muted-foreground">
        <span className="size-2 rounded-full bg-ok" aria-hidden="true" />
        <span>macOS 14+ · Apple Silicon &amp; Intel · Native Menu-Bar App</span>
      </div>
      <h1 className="max-w-4xl font-display text-4xl leading-[1.06] font-extrabold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
        Operate your coding subscriptions without hitting a wall.
      </h1>
      <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
        A native macOS menu-bar app for running multiple Claude, ChatGPT, Grok Build, and Antigravity accounts with live usage tracking, automatic failover, auto-maintainer PR &amp; CI loops, boat.dev containers, and funded slop.cash contributions.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Button asChild size="lg">
          <a href={dmgDownload} target="_blank" rel="noreferrer">
            <Download size={17} aria-hidden="true" />
            Download for macOS
          </a>
        </Button>
        <Button variant="outline" size="lg" onClick={onTryDemo}>
          <Play size={16} aria-hidden="true" />
          Try interactive demo
        </Button>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground">
        <span>Sloperator v{appVersion} Universal DMG</span>
        <span aria-hidden="true">·</span>
        <a href={releases} target="_blank" rel="noreferrer" className="rounded-sm underline decoration-border-strong underline-offset-4 transition-colors duration-fast ease-standard outline-none hover:text-foreground hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring">
          Release notes
        </a>
        <span aria-hidden="true">·</span>
        <a href={repoUrl} target="_blank" rel="noreferrer" className="rounded-sm underline decoration-border-strong underline-offset-4 transition-colors duration-fast ease-standard outline-none hover:text-foreground hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring">
          Source on GitHub
        </a>
      </div>

      <figure className="mt-12 w-full sm:mt-14">
        <div className="overflow-hidden rounded-xl border border-border-strong bg-card shadow-lg">
          <div className="flex items-center justify-between border-b border-border bg-surface-well px-4 py-2.5">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="size-2.5 rounded-full bg-border-strong" />
              <span className="size-2.5 rounded-full bg-border-strong" />
              <span className="size-2.5 rounded-full bg-border-strong" />
            </div>
            <span className="font-mono text-xs text-muted-foreground">Sloperator — Accounts</span>
            <span className="font-mono text-xs text-faint">macOS</span>
          </div>
          <img
            src="/screenshot.png"
            alt="Sloperator desktop app showing GitHub accounts, Claude and ChatGPT subscription usage bars with automatic failover, and Maintainer and Contributor sidebar status badges"
            width={2640}
            height={1660}
            className="block h-auto w-full bg-background"
          />
        </div>
        <figcaption className="mt-3 text-center font-mono text-xs text-faint">
          Real desktop interface: Accounts, Maintainer, and Contributor loops running natively from your menu bar.
        </figcaption>
      </figure>
    </section>
  );
}

function FeaturesSection() {
  return (
    <section id="features" className="border-t border-border py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-bold tracking-widest text-primary uppercase">Capabilities</p>
          <h2 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
            Built for developers who run agents all day.
          </h2>
          <p className="mt-3 text-base leading-relaxed text-muted-foreground">
            Single-user desktop architecture with zero cloud proxy. Every loop shows its exact phase, heartbeat, and live log—never stopping silently.
          </p>
        </div>
        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card key={feature.title} className="gap-3 p-5 transition-colors duration-fast ease-standard hover:border-border-strong">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex size-9 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span className="rounded-sm border border-border bg-surface-well px-2 py-0.5 font-mono text-xs text-muted-foreground">
                    {feature.badge}
                  </span>
                </div>
                <CardTitle className="mt-1 text-lg">{feature.title}</CardTitle>
                <p className="text-sm leading-relaxed text-muted-foreground">{feature.detail}</p>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function SecuritySection({ onTryDemo }: LandingPageProps) {
  return (
    <section id="security" className="border-t border-border py-16 sm:py-20">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-5 sm:px-8 lg:grid-cols-2">
        <Card className="gap-5 p-6 sm:p-7">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-9 items-center justify-center rounded-md border border-ok/35 bg-ok/10 text-ok">
              <Lock size={18} aria-hidden="true" />
            </span>
            <div>
              <p className="font-mono text-xs font-bold tracking-widest text-ok uppercase">Trust boundaries</p>
              <CardTitle className="mt-0.5 text-xl">Security &amp; isolation</CardTitle>
            </div>
          </div>
          <ul className="flex flex-col gap-4">
            {securityPoints.map((point) => (
              <li key={point.title} className="flex flex-col gap-1 border-b border-border pb-4 last:border-b-0 last:pb-0">
                <span className="text-sm font-bold text-foreground">{point.title}</span>
                <span className="text-sm leading-relaxed text-muted-foreground">{point.detail}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="justify-between gap-6 p-6 sm:p-7">
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-9 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
                <Terminal size={18} aria-hidden="true" />
              </span>
              <div>
                <p className="font-mono text-xs font-bold tracking-widest text-primary uppercase">Requirements</p>
                <CardTitle className="mt-0.5 text-xl">Local CLIs &amp; macOS host</CardTitle>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Sloperator is a lightweight Tauri 2 native app—no Electron and no Node background process. Closing the window hides it to the menu bar so loops keep running.
            </p>
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-well p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-bold tracking-wider text-muted-foreground uppercase">Provider &amp; Git CLIs</span>
                <span className="font-mono text-faint">Auto-checked inline</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {coreClis.map((cli) => (
                  <code key={cli} className="rounded-sm border border-border-strong bg-card px-2.5 py-1 font-mono text-xs font-semibold text-foreground">
                    {cli}
                  </code>
                ))}
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                <span className="font-mono font-bold tracking-wider text-muted-foreground uppercase">Optional</span>
                <span className="font-mono text-faint">One-click install in Accounts</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {optionalClis.map((cli) => (
                  <code key={cli} className="rounded-sm border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground">
                    {cli}
                  </code>
                ))}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-md border border-border bg-surface-well px-3.5 py-2.5">
                <dt className="font-mono text-xs text-muted-foreground">Platform</dt>
                <dd className="mt-0.5 font-semibold text-foreground">macOS 14.0+ Universal</dd>
              </div>
              <div className="rounded-md border border-border bg-surface-well px-3.5 py-2.5">
                <dt className="font-mono text-xs text-muted-foreground">Distribution</dt>
                <dd className="mt-0.5 font-semibold text-foreground">Universal DMG Installer</dd>
              </div>
            </dl>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
            <Button asChild>
              <a href={dmgDownload} target="_blank" rel="noreferrer">
                <Download size={16} aria-hidden="true" />
                Download Sloperator.dmg
              </a>
            </Button>
            <Button variant="outline" onClick={onTryDemo}>
              Try interactive demo
            </Button>
          </div>
        </Card>
      </div>
    </section>
  );
}

function BottomCta({ onTryDemo }: LandingPageProps) {
  return (
    <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-8 sm:pb-24">
      <div className="flex flex-col items-start justify-between gap-6 rounded-xl border border-border-strong bg-card p-7 sm:flex-row sm:items-center sm:p-10">
        <div className="max-w-xl">
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Ready to put your subscriptions on autopilot?
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Install the macOS app to connect your real accounts, or launch the browser demo to walk through Accounts, Maintainer, and Contributor with zero sign-ins.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <Button asChild size="lg">
            <a href={dmgDownload} target="_blank" rel="noreferrer">
              <Download size={17} aria-hidden="true" />
              Download for macOS
            </a>
          </Button>
          <Button variant="outline" size="lg" onClick={onTryDemo}>
            <Play size={16} aria-hidden="true" />
            Try interactive demo
          </Button>
        </div>
      </div>
    </section>
  );
}

function LandingFooter({ onTryDemo }: LandingPageProps) {
  return (
    <footer className="border-t border-border bg-card/50">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-xs text-muted-foreground sm:px-8">
        <div className="flex items-center gap-2.5">
          <SlopMark size={20} />
          <SlopWordmark className="text-sm" />
          <span className="font-mono text-faint">v{appVersion}</span>
        </div>
        <div className="flex flex-wrap items-center gap-5 font-medium">
          <a href={slopCashUrl} target="_blank" rel="noreferrer" className="rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            slop.cash
          </a>
          <a href={repoUrl} target="_blank" rel="noreferrer" className="rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            GitHub
          </a>
          <a href={releases} target="_blank" rel="noreferrer" className="rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Releases
          </a>
          <button
            type="button"
            onClick={onTryDemo}
            className="rounded-sm text-muted-foreground transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            Interactive demo
          </button>
        </div>
      </div>
    </footer>
  );
}

export function LandingPage({ onTryDemo }: LandingPageProps) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <LandingHeader onTryDemo={onTryDemo} />
      <main>
        <HeroSection onTryDemo={onTryDemo} />
        <FeaturesSection />
        <SecuritySection onTryDemo={onTryDemo} />
        <BottomCta onTryDemo={onTryDemo} />
      </main>
      <LandingFooter onTryDemo={onTryDemo} />
    </div>
  );
}
