// spec/tui/index.md, "Run the loops without a screen"
import { Effect, Layer } from "effect";
import { AccountSpec, Accounts, Engine, GitHub, Host, type LogLine, Maintainer, type World } from "@repo/app";
import { headlessReady } from "../gen/tui.ts";

export async function setupNeeded(world: World, demo: boolean): Promise<string> {
  const directory = world.directory.get();
  const read = Effect.gen(function* () {
    const subscriptions = yield* Effect.forEach(directory.accounts, (entry) => Accounts.stateOf(entry.id));
    let followed = false;
    let linked = false;
    for (const project of directory.projects) {
      if (!(yield* Maintainer.projectNow(project.id)).followed) continue;
      followed = true;
      if (directory.github.some((entry) => entry.handle === project.handle) && (yield* GitHub.usable(project.handle))) {
        linked = true;
        break;
      }
    }
    const at = yield* Engine.seconds();
    const usable = subscriptions.some((state) =>
      AccountSpec.room(AccountSpec.canElapse(state, at) ? AccountSpec.elapse(state, at).state : state));
    return { usable, followed, linked };
  });
  const { usable, followed, linked } = await Effect.runPromise(Effect.provideService(read, Engine.World, world));
  if (headlessReady(demo, usable, followed, linked)) return "";
  return [
    !usable && "Use Accounts to sign in to a subscription with usage left.",
    !followed && "Use Maintainer to follow a repository.",
    followed && !linked && "Use Accounts to sign in to GitHub for a followed repository.",
  ].filter(Boolean).join(" ");
}

type Report = (line: string) => void;

function retainedLines(previous: readonly LogLine[] | undefined, lines: readonly LogLine[]): number {
  const first = lines[0];
  if (!previous || !first) return 0;
  const start = Math.max(0, previous.length - lines.length, previous.indexOf(first));
  for (let offset = start; offset < previous.length; offset++) {
    let index = offset;
    while (index < previous.length) {
      const old = previous[index];
      const next = lines[index - offset];
      if (old !== next && (old.at !== next.at || old.tone !== next.tone || old.text !== next.text)) break;
      index++;
    }
    if (index === previous.length) return previous.length - offset;
  }
  return 0;
}

export function watchEvents(world: World, report: Report) {
  let before = world.directory.get();
  return world.directory.subscribe(() => {
    const now = world.directory.get();
    if (now.logs !== before.logs) {
      for (const [key, lines] of Object.entries(now.logs)) {
        const previous = before.logs[key];
        if (lines === previous) continue;
        const area = key === "app" ? "App" : key === "accounts" ? "Accounts" : key.startsWith("contributor/") ? "Contributor" : "Maintainer";
        for (const line of lines.slice(retainedLines(previous, lines))) {
          const kind = line.tone === "Bad" ? "warning" : line.tone === "Good" ? "success" : "update";
          report(`${area} ${kind}`);
        }
      }
    }
    for (const need of now.needs) {
      if (!before.needs.some((prior) => prior.key === need.key && prior.text === need.text)) {
        report(`${need.area} needs a person`);
      }
    }
    before = now;
  });
}

export function withoutScreen(layer: Layer.Layer<Host>, world: World, report: Report) {
  const wait = () => Effect.andThen(Effect.sync(() => { report("Waiting for a person in the interactive terminal"); }), Effect.never);
  return Layer.provide(Layer.effect(Host, Effect.map(Host, (host) => Host.of({
    ...host,
    open: wait,
    say: wait,
    attention: () => Effect.void,
    notify: (_title, body) => Effect.sync(() => {
      if (!world.directory.get().needs.some((need) => need.text === body)) report("Notification");
    }),
  }))), layer);
}
