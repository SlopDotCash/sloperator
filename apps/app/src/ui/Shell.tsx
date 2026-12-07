import { App } from "./App.tsx";
import { useSloperator } from "./here.ts";
import { LandingPage } from "./LandingPage.tsx";
import { navigateTo, useIsDemoRoute } from "./route.ts";

function BrowserShell() {
  const demo = useIsDemoRoute();
  return demo ? <App onExitDemo={() => navigateTo("/")} /> : <LandingPage onTryDemo={() => navigateTo("/demo")} />;
}

export function Shell() {
  const { simulated } = useSloperator();
  return simulated ? <BrowserShell /> : <App />;
}
