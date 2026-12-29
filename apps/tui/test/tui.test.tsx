import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { Effect, Exit, Layer, ManagedRuntime } from "effect";
import { Box } from "ink";
import { build } from "vite";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { Accounts, Engine, Host, type HostFailed, ProjectSpec, appVersion, worldOver } from "@repo/app";
import { keeperFor, keyringOf } from "../gen/tui.ts";
import { board } from "../src/board.ts";
import { setupNeeded, watchEvents, withoutScreen } from "../src/headless.ts";
import { installPlan, linuxGitPlan, locate, nodeHost, widened } from "../src/host.node.ts";
import { chooseVault, privateFile, serviceOf } from "../src/keeper.ts";
import { dataFolder, holdFolder, systemOf } from "../src/places.ts";
import { macPty } from "../src/processes.ts";
import { validatedUrl, withoutCredentials } from "../src/requests.ts";
import { folderStorage } from "../src/storage.ts";
import { keys, opened, shown } from "./terminal.tsx";
import { Machine, machine } from "../gen/tui.effect.vibe";
import { Asked } from "../src/ui/ask.tsx";
import { accepted } from "../src/ui/asking.ts";

const open: ReturnType<typeof opened>[] = [];
const start = (...args: Parameters<typeof opened>) => {
  const made = opened(...args);
  open.push(made);
  return made;
};
afterEach(async () => {
  for (const made of open.splice(0)) await made.close();
});

it('Does what a confirmation asks only once the terminal has accepted the yes, and nothing when it was not asking (spec/tui/index.md, "What cannot be undone is done only from a confirmation the person answered yes"; spec/tui/index.md, "While the terminal asks something, the keys answer it and nothing else moves")', async () => {
  const cell = ManagedRuntime.make(machine());
  let ran = 0;
  const send = (event: Parameters<typeof Machine.Service.send>[0]) => cell.runPromiseExit(Effect.flatMap(Machine, (terminal) => terminal.send(event)));
  const question = { kind: "Confirming" as const, text: "Remove ada-lovelace?", yes: "remove", run: () => { ran += 1; } };
  const refused = shown(<Asked question={question} answered={() => undefined} confirmed={() => accepted(send({ type: "confirm" }))} height={20} width={80} />);
  await refused.press("y");
  expect(ran).toBe(0);
  refused.close();
  expect(Exit.isSuccess(await send({ type: "ask", asking: "Confirming" }))).toBe(true);
  const asked = shown(<Asked question={question} answered={() => undefined} confirmed={() => accepted(send({ type: "confirm" }))} height={20} width={80} />);
  await asked.press("y");
  expect(ran).toBe(1);
  asked.close();
  await cell.dispose();
});

it('Reads a long trace in a small terminal with its title, what it is and where it is always in view (spec/tui/index.md, "Story: Run Sloperator in a terminal")', async () => {
  const text = Array.from({ length: 40 }, (_, line) => `{"line":${line},"text":"${"x".repeat(line % 3 === 0 ? 120 : 10)}"}`).join("\n");
  const reader = shown(<Box width={50} height={16}><Asked question={{ kind: "Reading", title: "ada-lovelace/difference-engine #45", about: "817 B · application/x-ndjson · sha256 c26d3fd0a1b2c3d4e5f6", text }} answered={() => undefined} confirmed={() => Promise.resolve(false)} height={16} width={50} /></Box>);
  for (const key of ["", "G", "k", keys.home]) {
    if (key !== "") await reader.press(key);
    const lines = reader.frame().split("\n").filter((line) => line.trim() !== "");
    expect(lines.length, reader.frame()).toBeLessThanOrEqual(16);
    expect(lines[1], reader.frame()).toContain("ada-lovelace/difference-engine #45");
    expect(lines[2]).toContain("817 B");
    expect(lines.some((line) => line.includes("of 40")), reader.frame()).toBe(true);
  }
  reader.close();
});

it('Moves between every area with one key, reads the keys, and quits only when asked twice or at ctrl-c (spec/tui/index.md, "Story: Run Sloperator in a terminal")', async () => {
  const tui = start();
  await tui.sees("› GitHub");
  await tui.sees("Subscriptions");
  await tui.sees("● git ");
  await tui.press("\u001b[B\u001b[B\u001b[B");
  await tui.sees(/^› Subscriptions/m);
  await tui.press(keys.home);
  await tui.press("2");
  await tui.sees("Follow a repository you maintain");
  await tui.press("3");
  await tui.sees("Funded projects");
  await tui.press("4");
  await tui.sees("No runs yet");
  await tui.press("5");
  await tui.sees("App diagnostics");
  await tui.press("?");
  await tui.sees("Keys");
  await tui.press("x");
  await tui.missing("Any key closes this");
  await tui.press("q");
  await tui.sees("Quit Sloperator?");
  await tui.press("n");
  await tui.missing("Quit Sloperator?");
  expect(tui.quits()).toBe(0);
  await tui.press("1");
  await tui.sees("› GitHub");
  const log = (text: string, tone: "Bad" | "Plain") => tui.engine.runPromise(Engine.note("app", text, tone));
  await log("Earlier failure", "Bad");
  await tui.sees("Earlier failure");
  await tui.press("D");
  await log("ordinary update", "Plain");
  await tui.missing("Earlier failure");
  tui.world.directory.edit((directory) => ({
    ...directory,
    logs: { ...directory.logs, app: Array.from({ length: 400 }, () => ({ at: 1, text: "At capacity", tone: "Bad" as const })) },
  }));
  await tui.sees("At capacity");
  await tui.press("D");
  await tui.missing("At capacity");
  await log("Later failure", "Bad");
  await tui.sees("Later failure");
  await tui.press("D");
  const focused = () => tui.frame().split("\n").find((line) => line.startsWith("›"));
  await tui.press("j", "j", "j");
  const third = focused();
  await tui.press(keys.home, "jjj");
  expect(focused()).toBe(third);
  await tui.press("kkk");
  await tui.sees("› GitHub");
  await tui.press("q");
  await tui.sees("Quit Sloperator?");
  await tui.press("y");
  expect(tui.quits()).toBe(1);
  const other = start();
  await other.sees("› GitHub");
  await other.press(keys.ctrlC);
  expect(other.quits()).toBe(1);
});

it('Adds GitHub accounts from gh (offered while GitHub only rate-limits that sign-in, not once revoked) and through the browser, switches the active one, and removes one only when confirmed (spec/app/github/index.md, "Story: Add a GitHub account"; spec/app/github/index.md, "A `gh` sign-in is offered for import while GitHub is only rate-limiting it"; spec/app/github/index.md, "Story: Switch the active GitHub account"; spec/tui/index.md, "What cannot be undone is done only from a confirmation the person answered yes")', async () => {
  const throttled = start((sim) => { sim.github.ghChecks = "rateLimited"; });
  await throttled.sees("u use an account from gh · s sign in with GitHub");
  await throttled.press("u");
  await throttled.sees("ada-at-work");
  await throttled.press(keys.enter);
  await throttled.sees(/ada-lovelace .*gh CLI Active/);
  const revoked = start((sim) => { sim.github.ghChecks = "revoked"; });
  await revoked.sees("● gh ");
  await revoked.sees(/s sign in with GitHub · c check gh$/m);
  expect(revoked.frame()).not.toContain("use an account from gh");
  await revoked.sees("Run gh auth login in another terminal");
  revoked.sim.github.ghChecks = "ok";
  await revoked.press("c");
  await revoked.sees("u use an account from gh");
  expect(revoked.sim.host.opened).toEqual([]);
  expect(revoked.world.directory.get().github).toEqual([]);
  const tui = start();
  await tui.sees("u use an account from gh");
  await tui.press("u");
  await tui.sees("Use a GitHub account from gh");
  await tui.sees("ada-at-work");
  await tui.press(keys.enter);
  await tui.sees(/ada-lovelace .*gh CLI Active/);
  await tui.focusOn("GitHub ·");
  await tui.sees("s sign in with GitHub");
  await tui.press(keys.enter);
  await tui.missing("Starting GitHub sign-in");
  await tui.press("s");
  await tui.time("2 seconds");
  await tui.sees("Finish the GitHub sign-in in your browser: https://app.slop.cash/api/github/authorize?flow=");
  await tui.time("2 seconds");
  await tui.sees(/grace-hopper .*OAuth Ready/);
  await tui.focusOn("grace-hopper");
  await tui.sees("a make active");
  await tui.press("a");
  await tui.sees(/grace-hopper .*OAuth Active/);
  await tui.focusOn("ada-lovelace");
  await tui.press("x");
  await tui.sees("Remove ada-lovelace?");
  await tui.press("n");
  await tui.missing("Remove ada-lovelace?");
  await tui.sees(/ada-lovelace .*gh CLI Ready/);
  await tui.press("x");
  await tui.press("y");
  await tui.missing("ada-lovelace gh CLI");
  expect(tui.frame()).toContain("grace-hopper");
});

it('Offers missing GitHub tools individually, refreshes a personal gh login, and waits for the person to import it (spec/app/github/index.md, "Story: Add a GitHub account"; spec/tui/index.md, "Story: Run Sloperator in a terminal")', async () => {
  const tui = start((sim) => {
    sim.host.missing.add("gh");
    sim.host.missing.add("git");
    sim.github.onThisMac.splice(0);
  });
  await tui.sees("Select gh below and press i to install it.");
  await tui.sees("git needed for repository work");
  await tui.focusOn("gh not installed");
  await tui.sees("i install gh");
  expect(tui.sim.host.missing).toEqual(new Set(["gh", "git"]));
  await tui.press("i");
  await tui.sees("Run gh auth login in another terminal");
  expect(tui.sim.host.missing).toEqual(new Set(["git"]));
  await tui.focusOn("git needed for repository work");
  await tui.press("i");
  await tui.sees("git installed");
  tui.sim.github.onThisMac.push("ada-lovelace");
  await tui.press(keys.home, "c");
  await tui.sees("u use ada-lovelace from gh · s sign in with GitHub");
  expect(tui.world.directory.get().github).toEqual([]);
  await tui.press("u");
  await tui.sees(/ada-lovelace .*gh CLI Active/);
  expect(tui.sim.host.opened).toEqual([]);
});

it('Adds subscription accounts, signs in with a pasted code, shows what is left, switches and removes them (spec/app/accounts/index.md, "Story: See what is left on each account"; spec/app/accounts/index.md, "Story: Stay signed in"; spec/app/accounts/roster.md, "Story: Switch the active account")', async () => {
  const tui = start((sim) => { sim.vendors.codes = true; });
  await tui.sees("Signed in locally as ada@local.mac");
  await tui.focusOn("Claude ·");
  await tui.press("l");
  await tui.sees(/ada@local\.mac \(local\) Active/);
  await tui.sees("5-hour");
  await tui.focusOn("Claude ·");
  await tui.press("n");
  await tui.sees("Sign in to Claude in your browser");
  await tui.sees("Paste code here if prompted");
  await tui.focusOn("Sign in to Claude");
  await tui.press("e");
  await tui.sees("Code from the browser");
  await tui.press("sim-code\r");
  await tui.time("5 seconds");
  await tui.sees(/Claude · 2 accounts/);
  await tui.missing("Sign in to Claude in your browser");
  await tui.focusOn("Ready");
  await tui.press("a");
  await tui.missing("(local) Active");
  await tui.focusOn("Subscriptions");
  await tui.press("R");
  await tui.focusOn("(local)");
  await tui.press("x");
  await tui.sees("Your local CLI sign-in and files are not touched");
  await tui.press("y");
  await tui.sees(/Claude · 1 account /);
});

it('Asks what to do when the active account runs out and switching is off, and switches to the one the person picks (spec/app/accounts/roster.md, "Story: Keep working when an account runs out")', async () => {
  const tui = start();
  await tui.sees("Signed in locally as ada@local.mac");
  await tui.focusOn("Claude ·");
  await tui.press("l");
  await tui.sees(/\(local\) Active/);
  await tui.focusOn("Claude ·");
  await tui.press("n");
  await tui.time("5 seconds");
  await tui.sees(/Claude · 2 accounts · switches by itself/);
  await tui.focusOn("Claude ·");
  await tui.press("t");
  await tui.sees(/Claude · 2 accounts · switches only when told/);
  const local = tui.world.directory.get().accounts.find((entry) => entry.local === true)?.id ?? "";
  await tui.engine.runPromise(Accounts.ranOut(local, "session", 10_000_000_000));
  await tui.sees(/ran out\. Another account is ready\./);
  await tui.focusOn("ran out");
  await tui.press("u");
  await tui.sees("Use another Claude account");
  await tui.press(keys.enter);
  await tui.missing("ran out.");
  await tui.missing("(local) Active");
  expect(tui.frame()).toMatch(/Ran out/);
});

it('Connects boat.dev and shows its sizes and boxes (spec/app/boat/index.md, "Story: Connect boat.dev"; spec/app/boat/index.md, "Story: Give each job a machine that fits it"; spec/app/boat/box.md, "Story: Run a job off my Mac")', async () => {
  const tui = start();
  await tui.sees("b sign in", 3000).catch(async () => { await tui.focusOn("boat.dev"); });
  await tui.focusOn("boat.dev");
  await tui.press("b");
  await tui.time("3 seconds");
  await tui.time("3 seconds");
  await tui.sees(/Sizes: Small/);
  await tui.sees("No boxes running");
  await tui.focusOn("boat.dev");
  await tui.sees("O sign out");
  await tui.press("O");
  await tui.missing("Sizes: Small");
});

it('Follows a repository, chooses what it starts with, how it cycles and its model, writes its instructions and criteria, starts it and reads its pull requests in progress, merged and closed, its issues, CI and log, then unfollows it (spec/app/maintainer/index.md, "Story: Follow a repository I maintain"; spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/maintainer/pr.md, "Story: Review, fix, finish and merge"; spec/app/maintainer/ci.md, "Story: Keep CI green on the branches I chose"; spec/app/maintainer/issue.md, "Story: Watch issues and fix real bugs automatically"; spec/tui/index.md, "A project opens from the Maintainer list on its pull requests, and Esc goes back to the list"; spec/tui/index.md, "An open project shows one tab at a time: pull requests in progress, merged, closed, its issues, or its log"; spec/tui/index.md, "What cannot be undone is done only from a confirmation the person answered yes")', async () => {
  const tui = start((sim) => { sim.vendors.spends.Claude.session = 0; sim.vendors.spends.Claude.long = 0; });
  await tui.sees("u use an account from gh");
  await tui.press("u");
  await tui.sees("ada-at-work");
  await tui.press(keys.enter);
  await tui.sees(/ada-lovelace .*Active/);
  await tui.focusOn("Claude ·");
  await tui.press("l");
  await tui.sees(/ada@local\.mac \(local\) Active/);
  await tui.press("2");
  await tui.press("f");
  await tui.sees("Follow a repository");
  await tui.sees("difference-engine");
  await tui.press("diffxyz");
  await tui.sees("Nothing matches “diffxyz”");
  await tui.press(keys.down);
  await tui.press(keys.esc);
  await tui.press("f");
  await tui.sees("Follow a repository");
  await tui.press("diffxyz");
  await tui.sees("Nothing matches “diffxyz”");
  await tui.press("\u007f\u007f\u007f");
  await tui.missing("analytical-engines/mill");
  await tui.sees("› ada-lovelace/difference-engine");
  await tui.press("e\r");
  await tui.sees(/ada-lovelace\/difference-engine Stopped/);
  await tui.sees("▾ Settings");
  await tui.focusOn("Starts with");
  await tui.press("m");
  await tui.sees("Model for Claude");
  await tui.press(keys.down, keys.enter);
  await tui.sees(/Starts with Active Claude · cycles \w+ · sonnet/);
  await tui.press("a");
  await tui.sees("Start with");
  await tui.press(keys.enter);
  await tui.sees(/Starts with Active Claude · cycles \w+ · sonnet/);
  await tui.press("c");
  await tui.sees("When an account runs out, cycle across");
  await tui.press(keys.home, keys.enter);
  await tui.sees(/cycles account · sonnet/);
  await tui.focusOn("My instructions");
  await tui.press(keys.enter);
  await tui.type("Keep the public API stable.");
  await tui.press("XYZ\u007f\u007f\u007f\r");
  await tui.sees("My instructions Keep the public API stable.");
  await tui.focusOn("Close PR criteria");
  await tui.press(keys.enter);
  await tui.type("Rewrites nobody asked for.");
  await tui.press(keys.enter);
  await tui.sees("Close PR criteria Rewrites nobody asked for.");
  await tui.focusOn("Watch CI and fix");
  await tui.press(" ");
  await tui.sees("[x] Watch CI and fix");
  await tui.focusOn("Watch issues");
  await tui.press(" ");
  await tui.sees("[x] Watch issues (bugs only)");
  await tui.sees("Issue criteria");
  await tui.focusOn("At once");
  await tui.press("-");
  await tui.sees("At once 9");
  await tui.press("+");
  await tui.sees("At once 10");
  await tui.focusOn("Branches");
  await tui.press("b");
  await tui.sees("Branches to watch");
  await tui.press(keys.enter);
  await tui.sees(/main (checking…|green|failing|running|no checks)/);
  await tui.focusOn("difference-engine");
  await tui.press("s");
  await tui.sees(/difference-engine (Watching|Working)/);
  await tui.press(keys.enter);
  await tui.sees(/difference-engine (Watching|Working)/);
  expect(tui.frame()).not.toMatch(/difference-engine Stopped/);
  tui.loops();
  for (let step = 0; step < 30; step += 1) await tui.time("30 seconds");
  await tui.sees(/In progress \d+ · \d+ needs you  Merged \d+  Closed \d+  Issues \d+  Log/);
  await tui.sees(/Needs you #44 Rewrite the mill in COBOL .*Refused/);
  await tui.sees(/main green/);
  await tui.focusOn("#44");
  await tui.press(keys.enter);
  await tui.sees("Review: It replaces working code with a rewrite nobody asked for.");
  await tui.sees("c close the pull request");
  await tui.press("c");
  await tui.sees("Close #44 Rewrite the mill in COBOL?");
  await tui.press("n");
  await tui.missing("Close #44 Rewrite the mill in COBOL?");
  await tui.sees(/Needs you #44/);
  await tui.press("c");
  await tui.sees("Close #44 Rewrite the mill in COBOL?");
  await tui.press("y");
  await tui.time("5 seconds");
  await tui.missing("Needs you #44");
  await tui.press(keys.tab);
  await tui.sees(/Merged by Sloperator #41 Fix carry propagation in the adder/);
  await tui.press(keys.tab);
  await tui.sees(/Closed #44 Rewrite the mill in COBOL/);
  await tui.press(keys.tab);
  await tui.sees(/PR opened #38 Carry is lost past the 31st digit · PR #51/);
  await tui.sees(/Skipped #40 Print tables as CSV/);
  await tui.press(keys.tab);
  await tui.sees(/\d+ lines/);
  await tui.press("\u001b[Z");
  await tui.sees(/PR opened #38/);
  await tui.press(keys.esc);
  await tui.sees(/› ● ada-lovelace\/difference-engine (Held|Watching|Working)/);
  await tui.press(keys.enter);
  await tui.sees(/In progress \d+/);
  await tui.focusOn("difference-engine");
  await tui.press("S");
  await tui.sees(/difference-engine Stopped/);
  await tui.press("U");
  await tui.sees("Unfollow ada-lovelace/difference-engine?");
  await tui.press("y");
  await tui.sees("Follow a repository you maintain");
}, 60_000);

it('Offers Slopbot in an open project, opens its page, and never shows it again once dismissed (spec/app/maintainer/index.md, "Story: Hear how Slopbot can bring contributors")', async () => {
  const tui = start();
  await tui.sees("u use an account from gh");
  await tui.press("u");
  await tui.sees("ada-at-work");
  await tui.press(keys.enter);
  await tui.sees(/ada-lovelace .*Active/);
  await tui.press("2", "f");
  await tui.sees("› ada-lovelace/difference-engine");
  await tui.press(keys.enter);
  await tui.sees(/ada-lovelace\/difference-engine Stopped/);
  const offer = "People help build your project, and you get paid.";
  expect(tui.frame()).not.toContain(offer);
  tui.loops();
  await tui.time("5 seconds");
  await tui.sees(offer);
  await tui.focusOn(offer);
  await tui.press("o");
  await vi.waitFor(() => { expect(tui.sim.host.opened).toContain("https://slop.cash/go/sloperator/slopbot"); });
  await tui.press("x");
  await tui.missing(offer);
  await tui.time("2 minutes");
  expect(tui.frame()).not.toContain(offer);
}, 60_000);

const contributing = async () => {
  const tui = start((sim) => {
    sim.vendors.spends.Claude.session = 0;
    sim.vendors.spends.Claude.long = 0;
  });
  await tui.sees("u use an account from gh");
  await tui.press("u");
  await tui.sees("ada-at-work");
  await tui.press(keys.enter);
  await tui.focusOn("Claude ·");
  await tui.press("n");
  await tui.time("5 seconds");
  await tui.sees(/Claude · 1 account/);
  await tui.press("3");
  await tui.sees(/Contributor Off/);
  await tui.sees("o turn on");
  return tui;
};

it('Turns the contributor on, works the best paid funded project first, shows each project\'s work, and changes its settings (spec/app/contributor/index.md, "Story: Contribute where it pays most"; spec/app/contributor/item.md, "Story: Do everything there is to do")', async () => {
  const tui = await contributing();
  await tui.focusOn("Account");
  await tui.press(keys.enter);
  await tui.sees("Contribute with");
  await tui.press(keys.down, keys.enter);
  await tui.sees(/Account Claude · ada@/);
  await tui.focusOn("Model");
  await tui.press(keys.enter);
  await tui.press("sonnet\r");
  await tui.sees("Model sonnet");
  await tui.focusOn("Contributor");
  await tui.press("o");
  await tui.sees(/Contributor (Looking for work|Working on)/);
  tui.loops();
  for (let step = 0; step < 6; step += 1) await tui.time("30 seconds");
  await tui.sees(/SlopDotCash\/asi \$2,000 (In hand|Has work left|Worked dry)/);
  const lines = tui.frame().split("\n");
  expect(lines.findIndex((line) => line.includes("SlopDotCash/asi"))).toBeLessThan(lines.findIndex((line) => line.includes("elizaOS/eliza")));
  await tui.focusOn("SlopDotCash/asi");
  await tui.press(keys.enter);
  await tui.sees("Work in SlopDotCash/asi");
  await tui.sees(/Issues · \d+|Gaps · \d+|Reviews · \d+|Proof · \d+/);
  await tui.focusOn("Contributor");
  await tui.press("o");
  await tui.sees(/Contributor Off/);
});

it('Keeps each run\'s trace, waits for approval on slop.cash before storing one, and lets the person read, withhold, share or remove it (spec/app/traces/index.md, "Story: Store my traces in slop.cash"; spec/app/slop/index.md, "Story: Sign in to slop.cash")', async () => {
  const tui = await contributing();
  tui.sim.slop.approves = false;
  await tui.press("o");
  tui.loops();
  for (let step = 0; step < 24; step += 1) await tui.time("30 seconds");
  await tui.press("4");
  expect(tui.sim.host.opened.filter((url) => url.startsWith("https://identity.slop.cash/"))).toHaveLength(1);
  await tui.sees(/traces waiting for upload/);
  await tui.sees(/Waiting .*Waiting for your approval on slop\.cash/);
  await tui.focusOn("traces waiting for upload");
  await tui.press("A");
  await tui.sees("Waiting for your approval on slop.cash");
  await tui.focusOn("Waiting for your approval on slop.cash");
  await tui.press("x");
  await tui.focusOn("Waiting");
  await tui.press(keys.enter);
  await tui.sees(/sha256 [0-9a-f]{64}/);
  await tui.press(keys.esc);
  await tui.missing("sha256");
  await tui.focusOn("Waiting");
  await tui.press("h");
  await tui.time("5 seconds");
  await tui.sees(/Withheld .*Contributor/);
  await tui.focusOn("Withheld");
  const withheld = tui.frame().split("\n").find((line) => line.startsWith("›")) ?? "";
  await tui.press("x");
  await tui.sees(/Remove .* from this computer\?/);
  await tui.press("y");
  await tui.time("5 seconds");
  await tui.missing(withheld.slice(2));
});

type HostShape = Parameters<typeof Host.of>[0];
const system = systemOf(process.platform) ?? "Linux";
const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
const folder = () => realpathSync(mkdtempSync(path.join(tmpdir(), "sloperator-")));

function hosted(support: string) {
  const pins = board();
  const made = nodeHost({ system, support, vault: privateFile(support), board: pins, env });
  const runtime = ManagedRuntime.make(Layer.merge(made.layer, Layer.succeed(Engine.World, worldOver(folderStorage(path.join(support, "state"))))));
  const run = <A,>(use: (host: HostShape) => Effect.Effect<A, HostFailed>) => runtime.runPromiseExit(Effect.flatMap(Host, use));
  return { pins, run, runtime };
}

const failure = <A,>(exit: Exit.Exit<A, unknown>): string => (Exit.isFailure(exit) ? JSON.stringify(exit.cause) : "");

it('Runs only the allowed tools, through the person\'s PATH, in a terminal when asked, and stops them when they overrun (spec/tui/index.md, "Story: Run Sloperator in a terminal")', async () => {
  const support = folder();
  const { run, runtime } = hosted(support);
  const version = await run((host) => host.run({ program: "git", args: ["--version"] }));
  expect(Exit.isSuccess(version) && version.value.out).toMatch(/^git version/);
  const typed: string[] = [];
  const tty = await run((host) => host.run({ program: "git", args: ["--version"], tty: true }, (line) => { typed.push(line); }));
  expect(Exit.isSuccess(tty) && tty.value.code).toBe(0);
  expect(typed.join("\n")).toMatch(/git version/);
  expect(failure(await run((host) => host.run({ program: "ssh", args: [] })))).toContain("ssh is not an allowed program");
  expect(failure(await run((host) => host.run({ program: "git", args: [], env: { PATH: "/tmp" } })))).toContain("environment variable PATH is not allowed");
  writeFileSync(path.join(support, "bash-env"), "");
  expect(Exit.isSuccess(await run((host) => host.run({ program: "git", args: ["--version"], env: { BASH_ENV: path.join(support, "bash-env") } })))).toBe(true);
  expect(failure(await run((host) => host.run({ program: "git", args: ["--version"], env: { BASH_ENV: "/tmp/elsewhere" } })))).toContain("environment variable BASH_ENV is not allowed");
  expect(failure(await run((host) => host.run({ program: "git", args: ["--version"], env: { ENV: path.join(support, "bash-env") } })))).toContain("environment variable ENV is not allowed");
  const told = await runtime.runPromise(Effect.flatMap(Host, (host) => Effect.map(host.environment(["HOME", "PATH", "SSH_CONNECTION"]), (seen) => ({ platform: host.platform, seen }))));
  expect(told.platform).toBe(system === "MacOS" ? "macos" : "linux");
  expect(told.seen.HOME).toBe(env.HOME);
  expect(told.seen.PATH).toBeUndefined();
  expect(failure(await run((host) => host.run({ program: "git", args: ["hash-object", "--stdin"], until: [1], timeout: 1 })))).toContain("TimedOut");
  const found = await run((host) => host.found("git"));
  expect(Exit.isSuccess(found) && found.value).toMatch(/\/git$/);
  expect(await runtime.runPromise(Effect.flatMap(Host, (host) => host.found("ssh")))).toBe("");
  const inside = await run((host) => host.run({ program: "git", args: ["init", "-q", "."], cwd: path.join(support, "work", "repo") }));
  expect(Exit.isSuccess(inside) && inside.value.code).toBe(0);
  expect(statSync(path.join(support, "work", "repo", ".git")).isDirectory()).toBe(true);
  await runtime.dispose();
});

it('Signs in through a terminal on both systems: answers a prompt that ends without a newline, and ignores a login shell that speaks another language (spec/app/accounts/index.md, "Story: Stay signed in"; spec/tui/index.md, "Story: Run Sloperator in a terminal")', async () => {
  const support = folder();
  const odd = path.join(support, "odd-shell");
  writeFileSync(odd, "#!/bin/sh\necho 'Unsupported use of =' >&2\nexit 3\n", { mode: 0o755 });
  const made = nodeHost({ system, support, vault: privateFile(support), board: board(), env: { ...env, SHELL: odd } });
  const runtime = ManagedRuntime.make(made.layer);
  const heard: string[] = [];
  const answer = (text: string) => { runtime.runFork(Effect.ignore(Effect.flatMap(Host, (host) => host.say("fill", text)))); };
  const filled = await runtime.runPromiseExit(Effect.flatMap(Host, (host) => host.run({
    program: "git",
    args: ["-c", "credential.helper=", "credential", "fill"],
    id: "fill",
    tty: true,
    input: "protocol=https\nhost=example.com\n\n",
    env: { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ASKPASS: "", SSH_ASKPASS: "", GIT_TERMINAL_PROMPT: "1" },
    timeout: 30,
  }, (line) => {
    heard.push(line);
    if (/Username for/.test(line)) answer("ada\n");
    if (/Password for/.test(line)) answer("hunter2\n");
  })));
  expect(heard.some((line) => line.startsWith("Username for 'https://example.com'"))).toBe(true);
  expect(Exit.isSuccess(filled) ? filled.value.out : failure(filled)).toContain("username=ada");
  expect(Exit.isSuccess(filled) ? filled.value.out : "").toContain("password=hunter2");
  expect(withoutCredentials({ Authorization: "Bearer gho_x", accept: "application/json", Cookie: "a=b" })).toEqual({ accept: "application/json" });
  await runtime.dispose();
}, 60_000);

it('Keeps its files in its own folder, readable by the person alone, and talks only HTTPS to GitHub and slop.cash (spec/tui/index.md, "Story: Run Sloperator in a terminal")', async () => {
  const support = folder();
  const { pins, run, runtime } = hosted(support);
  const file = path.join(support, "traces", "one.ndjson");
  expect(Exit.isSuccess(await run((host) => host.write(file, "kept")))).toBe(true);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(await runtime.runPromise(Effect.flatMap(Host, (host) => host.read(file)))).toBe("kept");
  expect(await runtime.runPromise(Effect.flatMap(Host, (host) => host.read(path.join(support, "missing"))))).toBe("");
  expect(await runtime.runPromise(Effect.flatMap(Host, (host) => host.list(path.join(support, "traces"))))).toEqual(["one.ndjson"]);
  expect(failure(await run((host) => host.write("/etc/sloperator", "no")))).toContain("is outside");
  expect(failure(await run((host) => host.read(`${support}/../escape`)))).toContain("is outside");
  expect(Exit.isSuccess(await run((host) => host.remove(path.join(support, "traces"))))).toBe(true);
  expect(await runtime.runPromise(Effect.flatMap(Host, (host) => host.list(path.join(support, "traces"))))).toEqual([]);
  expect(validatedUrl("http://api.github.com/")).toBe("http requests are not allowed");
  expect(validatedUrl("https://example.com/")).toBe("host example.com is not allowed");
  expect(validatedUrl("https://api.github.com:8443/")).toBe("port 8443 is not allowed");
  expect(validatedUrl("https://user:pass@api.github.com/")).toBe("credentials in request URLs are not allowed");
  expect(typeof validatedUrl("https://pipelines.actions.githubusercontent.com/x")).toBe("object");
  expect(failure(await run((host) => host.request({ method: "GET", url: "https://example.com/" })))).toContain("host example.com is not allowed");
  const zen = await run((host) => host.request({ method: "GET", url: "https://api.github.com/zen", headers: { "user-agent": "sloperator" } }));
  expect(Exit.isSuccess(zen) ? zen.value.status : 0).toBeGreaterThanOrEqual(200);
  expect(failure(await run((host) => host.open("file:///etc/passwd")))).toContain("file links are not opened");
  const headless = nodeHost({ system: "Linux", support, vault: privateFile(support), board: pins, env: {} });
  const manual = ManagedRuntime.make(headless.layer);
  const login = "https://app.slop.cash/api/github/authorize?flow=manual";
  await manual.runPromise(Effect.flatMap(Host, (host) => host.open(login)));
  expect(pins.get().opened).toBe(login);
  const denied = await manual.runPromiseExit(Effect.flatMap(Host, (host) => host.open("file:///tmp/private")));
  expect(Exit.isFailure(denied)).toBe(true);
  expect(pins.get().opened).toBe(login);
  pins.dismiss();
  expect(pins.get().opened).toBe("");
  await manual.dispose();
  await runtime.runPromise(Effect.flatMap(Host, (host) => Effect.ignore(host.notify("Merged", "#41 is in"))));
  await runtime.runPromise(Effect.flatMap(Host, (host) => host.attention(["#44 needs you"])));
  expect(pins.get().notice).toEqual({ title: "Merged", body: "#41 is in" });
  expect(pins.get().attention).toEqual(["#44 needs you"]);
  const plan = installPlan("Linux", "gh", "");
  expect("why" in plan ? plan.why : "").toContain("package manager");
  expect(installPlan("MacOS", "git", "")).toEqual({ file: "/usr/bin/xcode-select", args: ["--install"] });
  for (const os of ["Linux", "MacOS"] as const) {
    const download = installPlan(os, "gh", "/usr/bin:/bin");
    expect(download).toEqual({ file: "/bin/sh", args: ["-c", readFileSync(new URL("../../../desktop/src/gh-install.sh", import.meta.url), "utf8")] });
  }
  for (const manager of ["apt-get", "dnf", "pacman", "zypper"]) {
    const paths = ["/usr/bin/pkexec", `/usr/bin/${manager}`];
    const gui = linuxGitPlan(paths, true);
    expect("file" in gui && gui.file).toBe("/usr/bin/pkexec");
    expect("args" in gui && gui.args.slice(0, 2)).toEqual(["--disable-internal-agent", paths[1]]);
    expect("args" in gui && gui.args.at(-1)).toBe("git");
    const headless = linuxGitPlan(paths, false);
    expect("why" in headless && headless.why).toContain("in another terminal");
  }
  expect(linuxGitPlan(["/usr/bin/pkexec", "/tmp/apt-get"], true)).not.toHaveProperty("file");
  expect(linuxGitPlan(["/tmp/pkexec", "/usr/bin/dnf"], true)).not.toHaveProperty("file");
  await runtime.dispose();
});

it('Keeps sign-ins in the system keyring when it answers and keeps using it, otherwise in a file only the person can read, moved into the keyring once it answers, apart for each data folder (spec/tui/index.md, "Story: Keep my sign-ins safe on any machine")', async () => {
  const located = (program: string) => locate(program, widened(env.PATH ?? ""));
  const quiet = folder();
  const none = await Effect.runPromise(chooseVault(system, quiet, () => "", env));
  expect(none.vault.kind).toBe("PrivateFile");
  expect(none.status).toContain("readable by you alone");
  expect(none.warning).toContain("not the keyring");
  await Effect.runPromise(none.vault.keep("github/ada", "gho_file"));
  expect(statSync(path.join(quiet, "secrets.json")).mode & 0o777).toBe(0o600);
  expect(readFileSync(path.join(quiet, "keeper"), "utf8").trim()).toBe("PrivateFile");
  const ringed = folder();
  writeFileSync(path.join(ringed, "keeper"), `${keyringOf(system)}\n`);
  const silent = await Effect.runPromise(chooseVault(system, ringed, () => "/usr/bin/false", env));
  expect(silent.vault.kind).toBe(keyringOf(system));
  expect(silent.warning).toContain("did not answer");
  expect(existsSync(path.join(ringed, "secrets.json"))).toBe(false);
  const locked = path.join(folder(), "locked");
  writeFileSync(locked, "#!/bin/sh\necho 'the keyring is locked' >&2\nexit 2\n", { mode: 0o700 });
  writeFileSync(path.join(ringed, "secrets.json"), JSON.stringify({ "github/bob": "gho_BOB" }), { mode: 0o600 });
  const erring = await Effect.runPromise(chooseVault(system, ringed, () => locked, env));
  expect(await Effect.runPromise(erring.vault.recall("github/bob"))).toBe("gho_BOB");
  expect(JSON.stringify(await Effect.runPromiseExit(erring.vault.recall("github/zed")))).toContain("locked");
  rmSync(path.join(ringed, "secrets.json"));
  const gone = await Effect.runPromise(chooseVault(system, ringed, () => "", env));
  expect(gone.vault.kind).toBe(keyringOf(system));
  expect(gone.warning).toContain("was not found");
  expect(JSON.stringify(await Effect.runPromiseExit(gone.vault.keep("github/ada", "gho_lost")))).toContain("Missing");
  expect(existsSync(path.join(ringed, "secrets.json"))).toBe(false);
  const malformed = folder();
  const badFile = path.join(malformed, "secrets.json");
  writeFileSync(badFile, "[1]", { mode: 0o600 });
  expect(Exit.isFailure(await Effect.runPromiseExit(privateFile(malformed).keep("github/bob", "value")))).toBe(true);
  expect(readFileSync(badFile, "utf8")).toBe("[1]");
  const first = await Effect.runPromise(chooseVault(system, folder(), located, env));
  expect(first.vault.kind).toBe(keeperFor(system, first.vault.kind !== "PrivateFile", first.vault.kind !== "PrivateFile", "NotChosen"));
  const value = "{\"token\":\"gho_\\\"quoted\\\"\"}\nsecond line";
  await Effect.runPromise(first.vault.keep("github/ada", value));
  expect(await Effect.runPromise(first.vault.recall("github/ada"))).toBe(value);
  const moved = await Effect.runPromise(chooseVault(system, quiet, located, env));
  expect(moved.vault.kind).toBe(first.vault.kind);
  if (moved.vault.kind !== "PrivateFile") {
    expect(moved.status).toContain("1 moved there from secrets.json");
    expect(existsSync(path.join(quiet, "secrets.json"))).toBe(false);
    expect(await Effect.runPromise(moved.vault.recall("github/ada"))).toBe("gho_file");
    await Effect.runPromise(moved.vault.keep("github/ada", ""));
    expect(await Effect.runPromise(first.vault.recall("github/ada"))).toBe(value);
    expect(serviceOf(quiet)).not.toBe("cash.slop.sloperator");
    const newer = folder();
    const ring = await Effect.runPromise(chooseVault(system, newer, located, env));
    await Effect.runPromise(ring.vault.keep("github/ada", "gho_NEW"));
    writeFileSync(path.join(newer, "keeper"), "PrivateFile\n");
    writeFileSync(path.join(newer, "secrets.json"), JSON.stringify({ "github/ada": "gho_OLD", "github/bob": "gho_BOB" }), { mode: 0o600 });
    const merged = await Effect.runPromise(chooseVault(system, newer, located, env));
    expect(await Effect.runPromise(merged.vault.recall("github/ada"))).toBe("gho_NEW");
    expect(await Effect.runPromise(merged.vault.recall("github/bob"))).toBe("gho_BOB");
    expect(existsSync(path.join(newer, "secrets.json"))).toBe(false);
    await Effect.runPromise(merged.vault.keep("github/ada", ""));
    await Effect.runPromise(merged.vault.keep("github/bob", ""));
  }
  await Effect.runPromise(first.vault.keep("github/ada", ""));
  expect(await Effect.runPromise(first.vault.recall("github/ada"))).toBe("");
});

it('Lets exactly one of several terminals started at once take over a lock left by a process that ended (spec/tui/index.md, "One terminal works a data folder at a time")', () => {
  const places = path.join(root, "src", "places.ts");
  const contender = `import { holdFolder } from ${JSON.stringify(places)};\nprocess.stdout.write("ready");\nawait new Promise((go) => { process.stdin.once("data", go); });\nlet said;\ntry { const held = holdFolder(process.argv[1]); said = held.held ? "held" : "refused"; } catch (error) { said = "threw " + String(error); }\nprocess.stdout.write(said);\nif (said === "held") await new Promise((done) => { process.stdin.once("end", done); process.stdin.resume(); });\nprocess.stdin.destroy();\n`;
  const race = `import { spawn } from "node:child_process";\nimport { writeFileSync } from "node:fs";\nimport path from "node:path";\nconst support = process.argv[1];\nwriteFileSync(path.join(support, "terminal.lock"), "2147483646 0\\n");\nconst next = (child) => new Promise((done) => { child.stdout.once("data", (chunk) => { done(String(chunk)); }); child.once("close", (code) => { done("exit " + code); }); });\nconst children = Array.from({ length: 12 }, () => spawn(process.execPath, ["--input-type=module", "-e", ${JSON.stringify(contender)}, support], { stdio: ["pipe", "pipe", "inherit"] }));\nawait Promise.all(children.map(next));\nconst answers = children.map(next);\nfor (const child of children) child.stdin.write("go");\nconst said = await Promise.all(answers);\nfor (const child of children) child.stdin.end();\nprocess.stdout.write(said.join(","));\n`;
  for (let round = 0; round < 10; round += 1) {
    const said = spawnSync(process.execPath, ["--input-type=module", "-e", race, folder()], { encoding: "utf8", timeout: 30_000 }).stdout.split(",");
    expect(said.filter((one) => one !== "held" && one !== "refused"), said.join(",")).toEqual([]);
    expect(said.filter((one) => one === "held"), said.join(",")).toHaveLength(1);
    expect(said.filter((one) => one === "refused")).toHaveLength(11);
  }
});

it('Holds its data folder so that a second terminal on it refuses to start, and takes over a lock left by a process that ended (spec/tui/index.md, "One terminal works a data folder at a time")', () => {
  const support = folder();
  expect(dataFolder("MacOS", {}, "/Users/ada")).toBe("/Users/ada/Library/Application Support/Sloperator Terminal");
  expect(dataFolder("Linux", {}, "/home/ada")).toBe("/home/ada/.local/share/sloperator");
  expect(dataFolder("Linux", { XDG_DATA_HOME: "/data" }, "/home/ada")).toBe("/data/sloperator");
  expect(dataFolder("Linux", { SLOPERATOR_HOME: support }, "/home/ada")).toBe(support);
  const first = holdFolder(support);
  expect(first.held).toBe(true);
  const second = holdFolder(support, process.pid + 1);
  expect(second).toEqual({ held: false, holder: process.pid });
  if (first.held) first.release();
  writeFileSync(path.join(support, "terminal.lock"), "2147483646 0\n");
  const taken = holdFolder(support);
  expect(taken.held).toBe(true);
  if (taken.held) taken.release();
  writeFileSync(path.join(support, "terminal.lock"), "1 0\n");
  expect(holdFolder(support).held).toBe(true);
  const storage = folderStorage(path.join(support, "state"));
  storage.setItem("pull/ada-lovelace/engine/41", "{\"stage\":\"Merged\"}");
  expect(folderStorage(path.join(support, "state")).getItem("pull/ada-lovelace/engine/41")).toBe("{\"stage\":\"Merged\"}");
});

const root = path.resolve(import.meta.dirname, "..");
const bundle = path.join(root, "dist", "sloperator.js");

beforeAll(async () => {
  await build({ root, configFile: path.join(root, "vite.config.ts"), logLevel: "silent" });
}, 180_000);

const plain = (text: string): string => stripVTControlCharacters(text.replaceAll("\u001b[", "\n\u001b["));

function inTerminal(args: readonly string[], env: Readonly<Record<string, string>>) {
  const line = `stty cols 140 rows 44; exec ${JSON.stringify(process.execPath)} ${JSON.stringify(bundle)} ${args.join(" ")}`;
  const child: ChildProcess = process.platform === "darwin"
    ? spawn("/bin/bash", ["-c", macPty, line], { env: { ...process.env, CI: "true", ...env, TERM: "xterm-256color" } })
    : spawn("script", ["-qfec", line, "/dev/null"], { env: { ...process.env, CI: "true", ...env, TERM: "xterm-256color" } });
  let said = "";
  child.stdout?.on("data", (chunk: Buffer) => { said += chunk.toString("utf8"); });
  child.stderr?.on("data", (chunk: Buffer) => { said += chunk.toString("utf8"); });
  const exited = new Promise<number>((done) => { child.once("exit", (code) => { done(code ?? -1); }); });
  return {
    said: () => plain(said),
    sees: (text: string) => vi.waitFor(() => { expect(plain(said)).toContain(text); }, { timeout: 30_000, interval: 50 }),
    press: async (keys: string) => {
      child.stdin?.write(keys);
      await Effect.runPromise(Effect.sleep("300 millis"));
    },
    exited,
    stop: () => { child.kill("SIGKILL"); },
  };
}

it('Prints its version and its usage without a terminal (spec/tui/index.md, "Story: Run Sloperator in a terminal")', () => {
  const version = spawnSync(process.execPath, [bundle, "--version"], { encoding: "utf8" });
  expect(version.stdout.trim()).toBe(appVersion);
  const help = spawnSync(process.execPath, [bundle, "--help"], { encoding: "utf8" });
  expect(help.stdout).toContain("Usage: sloperator [--demo]");
  const wrong = spawnSync(process.execPath, [bundle, "--nope"], { encoding: "utf8" });
  expect(wrong.status).toBe(1);
  expect(wrong.stderr).toContain("unknown option --nope");
  const piped = spawnSync(process.execPath, [bundle], { encoding: "utf8", input: "" });
  expect(piped.stderr).toContain("needs an interactive terminal");
});

it('Runs the demonstration in a real terminal, moves between areas and quits when asked (spec/tui/index.md, "Story: Run Sloperator in a terminal"; spec/tui/index.md, "Quitting stops the loops, keeps what was stored, and gives the terminal back")', async () => {
  const shell = inTerminal(["--demo"], {});
  try {
    await shell.sees("A demonstration: it signs in to nothing");
    await shell.sees("Subscriptions");
    await shell.press("2");
    await shell.sees("Follow a repository you maintain");
    await shell.press("q");
    await shell.sees("Quit Sloperator?");
    await shell.press("y");
    expect(await shell.exited).toBe(0);
    expect(shell.said()).not.toContain("Error");
  } finally {
    shell.stop();
  }
}, 60_000);

it('Starts on this machine with its own data folder and keyring, refuses a second terminal on the same folder, and gives the folder back when it quits (spec/tui/index.md, "One terminal works a data folder at a time"; spec/tui/index.md, "Story: Keep my sign-ins safe on any machine")', async () => {
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), "sloperator-terminal-")));
  const first = inTerminal([], { SLOPERATOR_HOME: home });
  try {
    await first.sees("GitHub");
    await first.sees("Subscriptions");
    await first.press("5");
    await first.sees(`data in ${home}`);
    await first.sees("Sign-ins are kept in");
    expect(existsSync(path.join(home, "terminal.lock"))).toBe(true);
    const second = inTerminal([], { SLOPERATOR_HOME: home });
    expect(await second.exited).not.toBe(0);
    expect(second.said()).toContain("is already working");
    await first.press("q");
    await first.press("y");
    expect(await first.exited).toBe(0);
    expect(existsSync(path.join(home, "terminal.lock"))).toBe(false);
    expect(existsSync(path.join(home, "state"))).toBe(true);
  } finally {
    first.stop();
  }
}, 90_000);

it('Reports missing setup without a screen and leaves the folder free (spec/tui/index.md, "Run the loops without a screen")', () => {
  const home = folder();
  const launch = () => spawnSync(process.execPath, [bundle, "--headless"], { encoding: "utf8", env: { HOME: home, SLOPERATOR_HOME: home }, timeout: 12_000 });
  const empty = launch();
  expect(empty.status).toBe(1);
  expect(empty.stderr).toContain("Accounts");
  expect(empty.stderr).toContain("follow");
  expect(empty.stderr).not.toContain(home);
  const lock = path.join(home, "terminal.lock");
  expect(existsSync(lock)).toBe(false);
  const held = holdFolder(home);
  if (!held.held) throw new Error("folder not released");
  try {
    const busy = launch();
    expect(busy.status).toBe(1);
    expect(busy.stderr).toContain("already working");
    expect(busy.stderr).not.toContain(home);
    expect(existsSync(lock)).toBe(true);
  } finally {
    held.release();
  }
}, 30_000);

it('Runs headless demo without a terminal or data and exits on SIGTERM (spec/tui/index.md, "Run the loops without a screen")', async () => {
  const home = path.join(folder(), "unused");
  const child = spawn(process.execPath, [bundle, "--headless", "--demo"], { env: { SLOPERATOR_HOME: home }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", (part: Buffer) => { out += part.toString(); });
  child.stderr.on("data", (part: Buffer) => { err += part.toString(); });
  const closed = new Promise<number | null>((done) => { child.once("close", done); });
  try {
    await vi.waitFor(() => { expect(out, err).toContain("Demo loops started\n"); }, { timeout: 5000 });
    child.kill("SIGTERM");
    expect(await closed).toBe(0);
    expect(out).toMatch(/^Demo loops started\n(?:[ -~]+\n)*Loops stopped\n$/);
    expect(err).toBe("");
    expect(existsSync(home)).toBe(false);
  } finally {
    child.kill("SIGKILL");
  }
}, 15_000);

it('Starts headless only with usable saved accounts for a followed repository (spec/tui/index.md, "Run the loops without a screen")', async () => {
  const storage = folderStorage(folder());
  const account = { id: "primary", provider: "Claude" };
  const handle = "reader";
  const signed = { login: "SignedIn", provider: account.provider, expires: 2_000_000_000 };
  const check = () => setupNeeded(worldOver(storage), false);
  storage.setItem("account/primary", JSON.stringify(signed));
  storage.setItem("directory", JSON.stringify({ accounts: [account] }));
  expect(await check()).toBe("Use Maintainer to follow a repository.");
  storage.setItem("directory", JSON.stringify({ accounts: [account], github: [{ handle }], projects: [{ id: "sample/engine", handle }] }));
  expect(await check()).toContain("follow a repository");
  storage.setItem("project/sample/engine", JSON.stringify(ProjectSpec.follow(ProjectSpec.initial)));
  expect(await check()).toContain("sign in to GitHub");
  const linked = { held: 1, active: handle, handles: [handle], lapsed: [], signingIn: false };
  storage.setItem("github", JSON.stringify(linked));
  expect(await check()).toBe("");
  storage.setItem("github", JSON.stringify({ ...linked, lapsed: [handle] }));
  expect(await check()).toContain("sign in to GitHub");
  storage.setItem("github", JSON.stringify(linked));
  storage.setItem("account/primary", JSON.stringify({ ...signed, login: "Lapsed" }));
  expect(await check()).toContain("subscription");
  storage.setItem("account/primary", JSON.stringify({ ...signed, long: 100 }));
  expect(await check()).toContain("usage left");
  storage.setItem("account/primary", JSON.stringify({ ...signed, long: 100, longReset: 1 }));
  expect(await check()).toBe("");
});

it('Reports headless events once and leaves human decisions pending without exposing their contents (spec/tui/index.md, "Run the loops without a screen")', async () => {
  const support = folder();
  const pins = board();
  const world = worldOver(folderStorage(path.join(support, "state")));
  const output: string[] = [];
  const report = (line: string) => { output.push(line); };
  const made = nodeHost({ system, support, vault: privateFile(support), board: pins, env: {} });
  const runtime = ManagedRuntime.make(withoutScreen(made.layer, world, report));
  const stop = watchEvents(world, report);
  const text = "private marker\n\u001b[31m";
  const need = { key: "pull/1", area: "Maintainer" as const, text };
  try {
    world.directory.edit((dir) => ({ ...dir, needs: [need] }));
    await runtime.runPromise(Effect.flatMap(Host, (host) => host.notify("Sloperator", text)));
    world.directory.edit((dir) => ({ ...dir, needs: [{ ...need }] }));
    const line = { tone: "Bad" as const, at: 1, text };
    world.directory.edit((dir) => ({ ...dir, logs: { [text]: [line] } }));
    world.directory.edit((dir) => ({ ...dir, logs: { [text]: [line, { ...line }] } }));
    expect(output).toEqual(["Maintainer needs a person", "Maintainer warning", "Maintainer warning"]);
    const openLink = runtime.runFork(Effect.flatMap(Host, (host) => host.open("https://example.com/")));
    const answer = runtime.runFork(Effect.flatMap(Host, (host) => host.say("prompt", "yes")));
    await vi.waitFor(() => { expect(output.slice(3)).toEqual(Array<string>(2).fill("Waiting for a person in the interactive terminal")); });
    expect(openLink.pollUnsafe()).toBeUndefined();
    expect(answer.pollUnsafe()).toBeUndefined();
    expect(pins.get().opened).toBe("");
    expect(pins.get().notice).toBeUndefined();
    expect(world.directory.get().needs).toEqual([need]);
  } finally {
    stop();
    await runtime.dispose();
  }
});

it('Reports only new headless log entries across rotation, copies and repeated entries (spec/tui/index.md, "Run the loops without a screen")', async () => {
  const storage = folderStorage(folder());
  const saved = Array.from({ length: 400 }, (_, at) => ({ at, text: "earlier", tone: "Plain" }));
  storage.setItem("log/app", JSON.stringify(saved));
  const world = worldOver(storage);
  const output: string[] = [];
  const stop = watchEvents(world, (line) => { output.push(line); });
  try {
    await Effect.runPromise(Effect.provideService(Engine.note("app", "new", "Good"), Engine.World, world));
    const rotated = world.directory.get().logs.app ?? [];
    expect(rotated).toHaveLength(400);
    expect(rotated[0]?.at).toBe(1);
    expect(output.splice(0)).toEqual(["App success"]);

    const line = { at: 401, text: "same", tone: "Bad" as const };
    world.directory.edit((dir) => ({ ...dir, logs: { ...dir.logs, accounts: [line] } }));
    expect(output.splice(0)).toEqual(["Accounts warning"]);
    world.directory.edit((dir) => ({ ...dir, logs: { ...dir.logs, accounts: [line, line] } }));
    expect.soft(output.splice(0)).toEqual(["Accounts warning"]);
    world.directory.edit((dir) => ({ ...dir, logs: structuredClone(dir.logs) }));
    expect.soft(output.splice(0)).toHaveLength(0);
    world.directory.edit((dir) => ({ ...dir, logs: { ...dir.logs, app: [...structuredClone(rotated.slice(1)), line] } }));
    expect(output).toEqual(["App warning"]);
  } finally {
    stop();
  }
});
