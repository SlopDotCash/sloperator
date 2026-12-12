import { Button, Card, CardTitle, cn } from "@repo/ui";
import { ArrowUpRight, Box, Download, FileLock2, GitBranch, GitPullRequest, KeyRound, ShieldCheck, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { appVersion, archDownload, debDownload, dmgDownload, releases, repoUrl, slopCashUrl } from "./downloads.ts";
import { type View, views } from "./route.ts";
import { SlopMark, SlopWordmark } from "./SlopMark.tsx";

interface FeatureItem {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly detail: string;
}

const features: readonly FeatureItem[] = [
  {
    icon: KeyRound,
    title: "Switches accounts",
    detail: "Sign in to several Claude, ChatGPT, Grok Build and Antigravity plans. When one runs out, work moves to the next.",
  },
  {
    icon: ShieldCheck,
    title: "Maintains your repositories",
    detail: "Reviews, fixes and merges pull requests, fixes bugs from issues, and repairs failing CI.",
  },
  {
    icon: GitPullRequest,
    title: "Contributes for you",
    detail: "Puts unused plan time into funded slop.cash projects, and tests every change before it submits.",
  },
  {
    icon: GitBranch,
    title: "Several GitHub accounts",
    detail: "Keep work and personal apart. Each repository stays with the account you followed it from.",
  },
  {
    icon: Box,
    title: "Runs in containers",
    detail: "Outside contributors' code runs in a boat.dev container, not on your computer, unless you allow it.",
  },
  {
    icon: FileLock2,
    title: "Keeps your secrets",
    detail: "Each provider's own CLI does the sign-in. Traces are scrubbed before anything is shared.",
  },
];

const shots: Record<View, { readonly src: string; readonly alt: string }> = {
  Accounts: { src: "/screenshots/accounts.png", alt: "Accounts: GitHub, Claude, ChatGPT, Grok Build, Antigravity and boat.dev, with how much of each plan is used" },
  Maintainer: { src: "/screenshots/maintainer.png", alt: "Maintainer: a followed repository with its pull requests being reviewed, fixed and merged" },
  Contributor: { src: "/screenshots/contributor.png", alt: "Contributor: funded projects and what each one pays" },
};

const swapSeconds = 5;

const swapping = (index: number) => ({ animation: `swap ${views.length * swapSeconds}s linear ${index * swapSeconds - 0.6}s infinite backwards` });

const linkStyle = "rounded-sm transition-colors duration-fast ease-standard outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

function LandingHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
        <div className="flex items-center gap-2.5">
          <SlopMark size={28} />
          <SlopWordmark />
        </div>
        <nav aria-label="Primary" className="flex items-center gap-5 text-sm font-medium text-muted-foreground">
          <a href={repoUrl} target="_blank" rel="noreferrer" className={cn(linkStyle, "inline-flex items-center gap-1")}>
            GitHub
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <Button asChild size="sm">
            <a href="#download">Download</a>
          </Button>
        </nav>
      </div>
    </header>
  );
}

function Screens() {
  const [picked, setPicked] = useState<View>();
  return (
    <div className="mt-12 w-full overflow-hidden rounded-xl border border-border-strong bg-card shadow-lg sm:mt-14">
      <div className="flex items-center gap-4 border-b border-border bg-surface-well px-4 py-2">
        <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
        </div>
        <div role="group" aria-label="Screens" className="flex flex-1 items-center justify-center gap-1">
          {views.map((view, index) => (
            <button
              key={view}
              type="button"
              aria-pressed={picked === view}
              onClick={() => setPicked(picked === view ? undefined : view)}
              className={cn(linkStyle, "relative px-3 py-1.5 text-sm font-medium text-muted-foreground aria-pressed:text-foreground")}
            >
              {view}
              <span
                aria-hidden="true"
                style={picked === undefined ? swapping(index) : undefined}
                className={cn("absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-primary", (picked ?? views[0]) === view ? "opacity-100" : "opacity-0")}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="grid bg-background">
        {views.map((view, index) => (
          <img
            key={view}
            src={shots[view].src}
            alt={shots[view].alt}
            width={2360}
            height={1484}
            style={picked === undefined ? swapping(index) : undefined}
            className={cn("col-start-1 row-start-1 block h-auto w-full", (picked ?? views[0]) === view ? "opacity-100" : "opacity-0")}
          />
        ))}
      </div>
    </div>
  );
}

function HeroSection() {
  return (
    <section className="mx-auto flex max-w-6xl flex-col items-center px-5 pt-14 pb-12 text-center sm:px-8 sm:pt-20 sm:pb-16">
      <h1 className="max-w-4xl font-display text-4xl leading-[1.06] font-extrabold tracking-tight text-balance text-foreground sm:text-5xl lg:text-6xl">
        Automatic repository maintenance and contribution.
      </h1>
      <p className="mt-5 max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
        Sloperator manages multiple subscriptions from each provider so you can effectively handle issues as they arrive, automatically review and merge pull requests, and earn money contributing to slop.cash projects.
      </p>
      <div id="download" className="mt-8 flex scroll-mt-24 flex-wrap items-center justify-center gap-3">
        <Button asChild size="lg">
          <a href={dmgDownload} target="_blank" rel="noreferrer">
            <Download size={17} aria-hidden="true" />
            macOS
          </a>
        </Button>
        <Button asChild variant="outline" size="lg">
          <a href={archDownload} target="_blank" rel="noreferrer">
            <Download size={17} aria-hidden="true" />
            Omarchy / Arch
          </a>
        </Button>
        <Button asChild variant="outline" size="lg">
          <a href={debDownload} target="_blank" rel="noreferrer">
            <Download size={17} aria-hidden="true" />
            Debian / Ubuntu
          </a>
        </Button>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        Linux packages are v{appVersion}. The macOS build can be older.{" "}
        <a href={`${releases}/latest`} className={cn(linkStyle, "underline underline-offset-4")}>Check its version and signing notes</a>
      </p>
      <Screens />
    </section>
  );
}

function FeaturesSection() {
  return (
    <section aria-label="What it does" className="border-t border-border py-16 sm:py-20">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-4 px-5 sm:px-8 md:grid-cols-2 lg:grid-cols-3">
        {features.map((feature) => {
          const Icon = feature.icon;
          return (
            <Card key={feature.title} className="gap-3 p-5">
              <div className="flex items-center gap-3">
                <Icon size={18} className="shrink-0 text-primary" aria-hidden="true" />
                <CardTitle className="text-lg">{feature.title}</CardTitle>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">{feature.detail}</p>
            </Card>
          );
        })}
      </div>
    </section>
  );
}

function LandingFooter() {
  return (
    <footer className="border-t border-border bg-card/50">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-xs text-muted-foreground sm:px-8">
        <div className="flex items-center gap-2.5">
          <SlopMark size={20} />
          <SlopWordmark className="text-sm" />
          <span className="font-mono text-faint">Web v{appVersion}</span>
        </div>
        <div className="flex flex-wrap items-center gap-5 font-medium">
          <a href={slopCashUrl} target="_blank" rel="noreferrer" className={linkStyle}>slop.cash</a>
          <a href={repoUrl} target="_blank" rel="noreferrer" className={linkStyle}>GitHub</a>
          <a href={releases} target="_blank" rel="noreferrer" className={linkStyle}>Releases</a>
        </div>
      </div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <LandingHeader />
      <main>
        <HeroSection />
        <FeaturesSection />
      </main>
      <LandingFooter />
    </div>
  );
}
