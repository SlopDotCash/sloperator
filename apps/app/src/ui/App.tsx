import { cn } from "@repo/ui";
import { useState } from "react";
import { AccountsScreen } from "./AccountsScreen.tsx";
import { ContainersScreen } from "./ContainersScreen.tsx";
import { ContributorScreen } from "./ContributorScreen.tsx";
import { GitHubScreen } from "./GitHubScreen.tsx";
import { MaintainerScreen } from "./MaintainerScreen.tsx";
import { OverviewScreen } from "./OverviewScreen.tsx";
import { SettingsScreen } from "./SettingsScreen.tsx";
import { TracesScreen } from "./TracesScreen.tsx";

const views = ["Overview", "Accounts", "GitHub", "Containers", "Maintainer", "Contributor", "Traces", "Settings"] as const;
type View = (typeof views)[number];

function Shown({ view, go }: { view: View; go: (view: View) => void }) {
  switch (view) {
    case "Overview": return <OverviewScreen go={go} />;
    case "Accounts": return <AccountsScreen />;
    case "GitHub": return <GitHubScreen />;
    case "Containers": return <ContainersScreen />;
    case "Maintainer": return <MaintainerScreen />;
    case "Contributor": return <ContributorScreen />;
    case "Traces": return <TracesScreen />;
    case "Settings": return <SettingsScreen />;
    default: {
      const _exhaustive: never = view;
      return _exhaustive;
    }
  }
}

export function App() {
  const [view, setView] = useState<View>("Overview");
  return (
    <div className="flex h-dvh bg-background text-foreground">
      <nav aria-label="Areas" className="flex w-48 shrink-0 flex-col gap-1 border-r border-border bg-card p-3 pt-10">
        {views.map((name) => (
          <button key={name} type="button" aria-current={name === view ? "page" : undefined} onClick={() => setView(name)} className={cn("rounded-md px-3 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", name === view ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-accent/60")}>
            {name}
          </button>
        ))}
      </nav>
      <main className="min-w-0 flex-1 overflow-y-auto"><Shown view={view} go={setView} /></main>
    </div>
  );
}
