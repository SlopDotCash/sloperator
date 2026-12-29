import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { type Duration, Effect, Fiber } from "effect";
import { HostFailed, type Ran, type Reason } from "@repo/app";

const maxOutputBytes = 8 * 1024 * 1024;
const headBytes = 1024 * 1024;
const maxLineBytes = 1024 * 1024;
const grace: Duration.Input = "2 seconds";
const drainGrace: Duration.Input = "500 millis";
const ttyPause: Duration.Input = "250 millis";

export const macPty = 'exec 4<&0; exec /usr/bin/script -q /dev/null /bin/sh -c "$0" < <(exec cat <&4) 4<&-';

export const failed = (what: string, why: string, reason: Reason = "Failed"): HostFailed => new HostFailed({ what, why, reason });

class Bounded {
  private readonly head: Buffer[] = [];
  private headSize = 0;
  private tail: Buffer[] = [];
  private tailSize = 0;
  private dropped = 0;

  push(bytes: Buffer): void {
    let rest = bytes;
    if (this.headSize < headBytes) {
      const taken = rest.subarray(0, headBytes - this.headSize);
      this.head.push(taken);
      this.headSize += taken.length;
      rest = rest.subarray(taken.length);
    }
    if (rest.length === 0) return;
    this.tail.push(rest);
    this.tailSize += rest.length;
    const room = maxOutputBytes - headBytes;
    while (this.tailSize > room && this.tail.length > 0) {
      const first = this.tail[0];
      const over = this.tailSize - room;
      if (first.length <= over) {
        this.tail.shift();
        this.tailSize -= first.length;
        this.dropped += first.length;
      } else {
        this.tail[0] = first.subarray(over);
        this.tailSize -= over;
        this.dropped += over;
      }
    }
  }

  text(): string {
    const marker = this.dropped > 0 ? Buffer.from(`\n… ${this.dropped} bytes dropped …\n`) : Buffer.alloc(0);
    return Buffer.concat([...this.head, marker, ...this.tail]).toString("utf8");
  }
}

export function plain(raw: string): string {
  let kept = "";
  for (let index = 0; index < raw.length; index += 1) {
    const letter = raw[index];
    if (letter !== "\u001b") {
      const code = letter.charCodeAt(0);
      if (letter === "\t" || (code >= 0x20 && code !== 0x7f)) kept += letter;
      continue;
    }
    const next = raw[index + 1];
    index += 1;
    if (next === "[") {
      while (index + 1 < raw.length) {
        index += 1;
        const inner = raw.charCodeAt(index);
        if (inner >= 0x40 && inner <= 0x7e) break;
      }
    } else if (next !== undefined && "]PX^_".includes(next)) {
      while (index + 1 < raw.length) {
        index += 1;
        if (raw[index] === "\u0007") break;
        if (raw[index] === "\u001b") {
          index += 1;
          break;
        }
      }
    } else if (next !== undefined && next >= " " && next <= "/") {
      while (index + 1 < raw.length) {
        index += 1;
        const inner = raw.charCodeAt(index);
        if (inner >= 0x30 && inner <= 0x7e) break;
        if (inner < 0x20 || inner > 0x2f) { index -= 1; break; }
      }
    }
  }
  return kept.trim();
}

export interface Spawn {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly input?: string;
  readonly keepOpen?: boolean;
  readonly typed?: boolean;
  readonly heardOut?: (line: string) => void;
  readonly heardErr?: (line: string) => void;
  readonly answered?: (line: string) => boolean;
}

export interface Running {
  readonly child: ChildProcessWithoutNullStreams;
  readonly spawned: Promise<string>;
  readonly exited: Promise<number>;
  readonly drained: Promise<void>;
  readonly answered: Promise<void>;
  readonly out: Bounded;
  readonly err: Bounded;
  say(this: void, text: string): boolean;
  close(this: void): void;
  alive(this: void): boolean;
  signal(this: void, name: NodeJS.Signals): void;
}

function lines(source: NodeJS.ReadableStream, kept: Bounded, each: (line: string) => void): Promise<void> {
  return new Promise((done) => {
    let line: Buffer[] = [];
    let size = 0;
    const emit = () => {
      const text = Buffer.concat(line).toString("utf8").replace(/[\r\n]+$/, "");
      line = [];
      size = 0;
      each(text);
    };
    source.on("data", (chunk: Buffer) => {
      kept.push(chunk);
      let start = 0;
      for (let index = 0; index < chunk.length; index += 1) {
        if (chunk[index] === 0x0a || size + index - start + 1 >= maxLineBytes) {
          line.push(chunk.subarray(start, index + 1));
          size += index + 1 - start;
          emit();
          start = index + 1;
        }
      }
      if (start < chunk.length) {
        line.push(chunk.subarray(start));
        size += chunk.length - start;
      }
    });
    const finish = () => {
      if (size > 0) emit();
      done();
    };
    source.on("end", finish);
    source.on("close", finish);
    source.on("error", finish);
  });
}

function typedLines(source: NodeJS.ReadableStream, kept: Bounded, each: (line: string) => void): Promise<void> {
  return new Promise((done) => {
    let line = "";
    let pause: Fiber.Fiber<void> | undefined;
    const said = () => {
      const text = plain(line);
      line = "";
      if (text === "") return;
      kept.push(Buffer.from(`${text}\n`));
      each(text);
    };
    source.on("data", (chunk: Buffer) => {
      if (pause) Effect.runFork(Fiber.interrupt(pause));
      for (const letter of chunk.toString("utf8")) {
        if (letter === "\n" || letter === "\r") said();
        else {
          line += letter;
          if (line.length >= maxLineBytes) said();
        }
      }
      pause = line === "" ? undefined : Effect.runFork(Effect.andThen(Effect.sleep(ttyPause), Effect.sync(said)));
    });
    const finish = () => {
      if (pause) Effect.runFork(Fiber.interrupt(pause));
      said();
      done();
    };
    source.on("end", finish);
    source.on("close", finish);
    source.on("error", finish);
  });
}

export const everyRunning = new Set<Running>();

export function started(asked: Spawn): Running {
  const child = spawn(asked.file, [...asked.args], { cwd: asked.cwd, env: { ...asked.env }, detached: true, stdio: ["pipe", "pipe", "pipe"] });
  const out = new Bounded();
  const err = new Bounded();
  let ended = false;
  const spawned = new Promise<string>((done) => {
    child.once("spawn", () => { done(""); });
    child.once("error", (error) => { done(error.message); });
  });
  let answer: () => void = () => undefined;
  const answered = new Promise<void>((done) => { answer = done; });
  const exited = new Promise<number>((done) => {
    child.once("exit", (code, signal) => {
      ended = true;
      done(code ?? (signal ? -1 : 0));
    });
    child.once("error", () => {
      ended = true;
      done(-1);
    });
  });
  const hearOut = (line: string) => {
    asked.heardOut?.(line);
    if (asked.answered?.(line)) answer();
  };
  const drained = Promise.all([
    asked.typed ? typedLines(child.stdout, out, hearOut) : lines(child.stdout, out, hearOut),
    lines(child.stderr, err, (line) => asked.heardErr?.(line)),
  ]).then(() => undefined);
  child.stdin.on("error", () => undefined);
  if (asked.input !== undefined && asked.input !== "") child.stdin.write(asked.input);
  if (!asked.keepOpen) child.stdin.end();
  const signal = (name: NodeJS.Signals) => {
    const pid = child.pid ?? 0;
    if (pid <= 0) return;
    try {
      process.kill(-pid, name);
    } catch {
      try { child.kill(name); } catch { return; }
    }
  };
  const made: Running = {
    child,
    spawned,
    exited,
    drained,
    answered,
    out,
    err,
    say: (text) => (!ended && child.stdin.writable ? child.stdin.write(text) : false),
    close: () => { if (child.stdin.writable) child.stdin.end(); },
    alive: () => !ended,
    signal,
  };
  everyRunning.add(made);
  void drained.then(() => exited).then(() => { everyRunning.delete(made); });
  return made;
}

export const within = (promise: Promise<unknown>, duration: Duration.Input): Effect.Effect<boolean> =>
  Effect.raceFirst(Effect.as(Effect.promise(() => promise), true), Effect.as(Effect.sleep(duration), false));

export const stopped = (running: Running, drainFor: Duration.Input = "100 millis"): Effect.Effect<void> => Effect.gen(function* () {
  if (running.alive()) {
    running.signal("SIGTERM");
    yield* within(running.exited, grace);
    if (running.alive()) running.signal("SIGKILL");
  }
  const drained = yield* within(running.drained, drainFor);
  if (!drained) running.signal("SIGKILL");
  running.child.stdout.destroy();
  running.child.stderr.destroy();
  running.child.stdin.destroy();
});

export type Ending = "Exited" | "Answered";

export interface Run {
  readonly spawn: Spawn;
  readonly what: string;
  readonly timeout?: number;
  readonly registered?: (running: Running) => void;
  readonly unregistered?: () => void;
}

export const ran = (run: Run): Effect.Effect<Ran, HostFailed> => Effect.scoped(Effect.gen(function* () {
  const running = yield* Effect.acquireRelease(
    Effect.try({ try: () => started(run.spawn), catch: (cause) => failed(run.what, cause instanceof Error ? cause.message : String(cause)) }),
    (found) => Effect.andThen(stopped(found), Effect.sync(() => run.unregistered?.())),
  );
  run.registered?.(running);
  const spawnFailed = yield* Effect.promise(() => running.spawned);
  if (spawnFailed !== "") return yield* Effect.fail(failed(run.what, spawnFailed));
  const ending = Effect.raceFirst(
    Effect.as(Effect.promise(() => running.exited), "Exited" as Ending),
    Effect.as(Effect.promise(() => running.answered), "Answered" as Ending),
  );
  const limited = run.timeout === undefined
    ? ending
    : Effect.timeoutOrElse(ending, { duration: `${run.timeout} seconds`, orElse: () => Effect.fail(failed(run.what, `${run.what} did not finish in ${run.timeout} s`, "TimedOut")) });
  const end = yield* limited;
  if (end === "Answered") {
    running.close();
    yield* within(running.exited, "1 second");
    yield* stopped(running);
    return { code: 0, out: running.out.text(), err: running.err.text() };
  }
  const code = yield* Effect.promise(() => running.exited);
  yield* stopped(running, drainGrace);
  return { code, out: running.out.text(), err: running.err.text() };
}));
