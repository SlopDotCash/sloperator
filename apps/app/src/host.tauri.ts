import { Channel, invoke } from "@tauri-apps/api/core";
import { Effect, Layer } from "effect";

import { type Answer, type Ask, type Command, Host, HostFailed, type Ran, type Reason } from "./host.vibe";

export const inTauri: boolean = "__TAURI_INTERNALS__" in globalThis;

type Heard = { readonly kind: "line"; readonly text: string } | { readonly kind: "done"; readonly ran: Ran } | { readonly kind: "failed"; readonly failure: unknown };

const reasons: readonly Reason[] = ["Missing", "TimedOut", "Stopped", "Offline", "Failed"];

function refused(what: string, cause: unknown): HostFailed {
  if (typeof cause === "object" && cause !== null && "why" in cause && typeof cause.why === "string") {
    const reason = "reason" in cause ? reasons.find((known) => known === cause.reason) : undefined;
    return new HostFailed({ what, why: cause.why, reason: reason ?? "Failed" });
  }
  return new HostFailed({ what, why: cause instanceof Error ? cause.message : String(cause), reason: "Failed" });
}

const call = <A>(what: string, command: string, args: Record<string, unknown>): Effect.Effect<A, HostFailed> =>
  Effect.tryPromise({ try: () => invoke<A>(command, args), catch: (cause) => refused(what, cause) });

export const TRAY_NAVIGATE_EVENT = "sloperator:tray-navigate";
export const QUIT_EVENT = "sloperator:quit";

export interface TrayNavigate {
  readonly id: string;
  readonly index: number | null;
  readonly line: string | null;
}

function parseTrayNavigate(detail: unknown): TrayNavigate | undefined {
  if (typeof detail !== "object" || detail === null || !("id" in detail) || typeof detail.id !== "string") {
    return undefined;
  }
  const index = "index" in detail && typeof detail.index === "number" ? detail.index : null;
  const line = "line" in detail && typeof detail.line === "string" ? detail.line : null;
  return { id: detail.id, index, line };
}

export function onTrayNavigate(handler: (target: TrayNavigate) => void): () => void {
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    const target = parseTrayNavigate(event.detail);
    if (target) handler(target);
  };
  globalThis.addEventListener(TRAY_NAVIGATE_EVENT, listener);
  return () => { globalThis.removeEventListener(TRAY_NAVIGATE_EVENT, listener); };
}

export function onQuit(handler: () => void): () => void {
  const listener = () => { handler(); };
  globalThis.addEventListener(QUIT_EVENT, listener);
  return () => { globalThis.removeEventListener(QUIT_EVENT, listener); };
}

function run(command: Command, heard?: (line: string) => void): Effect.Effect<Ran, HostFailed> {
  return Effect.callback<Ran, HostFailed>((resume) => {
    const id = command.id ?? crypto.randomUUID();
    const what = `run ${command.program}`;
    let settled = false;
    const channel = new Channel<Heard>((said) => {
      if (settled) return;
      switch (said.kind) {
        case "line": heard?.(said.text); return;
        case "done": settled = true; resume(Effect.succeed(said.ran)); return;
        case "failed": settled = true; resume(Effect.fail(refused(what, said.failure))); return;
        default: {
          const _exhaustive: never = said;
          return _exhaustive;
        }
      }
    });
    invoke("host_run", { command: { ...command, id }, heard: channel }).catch((cause: unknown) => {
      if (settled) return;
      settled = true;
      resume(Effect.fail(refused(what, cause)));
    });
    return Effect.promise(() => {
      settled = true;
      return invoke("host_stop", { id }).catch(() => undefined);
    });
  });
}

function install(program: string, heard?: (line: string) => void): Effect.Effect<Ran, HostFailed> {
  return Effect.callback<Ran, HostFailed>((resume) => {
    const id = crypto.randomUUID();
    const what = `install ${program}`;
    let settled = false;
    const channel = new Channel<Heard>((said) => {
      if (!settled && said.kind === "line") heard?.(said.text);
    });
    invoke<Ran>("host_install", { program, id, onEvent: channel })
      .then((ran) => {
        if (settled) return;
        settled = true;
        resume(Effect.succeed(ran));
      })
      .catch((cause: unknown) => {
        if (settled) return;
        settled = true;
        resume(Effect.fail(refused(what, cause)));
      });
    return Effect.promise(() => {
      settled = true;
      return invoke("host_stop", { id }).catch(() => undefined);
    });
  });
}

function request(ask: Ask): Effect.Effect<Answer, HostFailed> {
  return Effect.callback<Answer, HostFailed>((resume) => {
    const id = crypto.randomUUID();
    const what = `${ask.method} ${ask.url}`;
    let settled = false;
    invoke<Answer>("host_request", { ask: { ...ask, id } })
      .then((answer) => {
        if (settled) return;
        settled = true;
        resume(Effect.succeed(answer));
      })
      .catch((cause: unknown) => {
        if (settled) return;
        settled = true;
        resume(Effect.fail(refused(what, cause)));
      });
    return Effect.promise(() => {
      settled = true;
      return invoke("host_stop", { id }).catch(() => undefined);
    });
  });
}

export const tauriHost: Layer.Layer<Host> = Layer.effect(
  Host,
  Effect.map(
    Effect.promise(() => invoke("host_reset").then(() => Promise.all([invoke<string>("host_support"), invoke<string>("host_platform")]))),
    ([support, platform]) =>
      Host.of({
        support,
        simulated: false,
        platform,
        run,
        install,
        say: (id: string, text: string) => call<undefined>(`say to ${id}`, "host_say", { id, text }),
        found: (program: string) => call<string>(`find ${program}`, "host_found", { program }),
        request,
        keep: (name: string, value: string) => call<undefined>(`keep ${name}`, "host_keep", { name, value }),
        recall: (name: string) => call<string>(`recall ${name}`, "host_recall", { name }),
        open: (url: string) => call<undefined>(`open ${url}`, "host_open", { url }),
        write: (path: string, text: string) => call<undefined>(`write ${path}`, "host_write", { path, text }),
        read: (path: string) => call<string>(`read ${path}`, "host_read", { path }),
        remove: (path: string) => call<undefined>(`remove ${path}`, "host_remove", { path }),
        list: (path: string) => call<readonly string[]>(`list ${path}`, "host_list", { path }),
        environment: (names: readonly string[]) => call<Readonly<Record<string, string>>>("read the environment", "host_environment", { names }),
        exists: (path: string) => call<boolean>(`look for ${path}`, "host_exists", { path }),
        notify: (title: string, body: string) => call<undefined>(`notify ${title}`, "host_notify", { title, body }),
        attention: (lines: readonly string[]) => call<undefined>("menu bar", "host_attention", { lines }),
      }),
  ),
);
