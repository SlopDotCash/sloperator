import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { Effect } from "effect";
import type { HostFailed } from "@repo/app";
import { failed } from "./processes.ts";

const maxReadBytes = 16 * 1024 * 1024;

export function inside(root: string, asked: string): string | HostFailed {
  if (!path.isAbsolute(asked) || asked.split("/").some((part) => part === ".." || part === ".")) return failed(`use ${asked}`, `${asked} is outside ${root}`);
  const relative = path.relative(root, asked);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return failed(`use ${asked}`, `${asked} is outside ${root}`);
  return path.join(root, relative);
}

export async function noSymlinks(root: string, file: string): Promise<string> {
  const relative = path.relative(root, file);
  let current = root;
  for (const part of relative === "" ? [] : relative.split(path.sep)) {
    current = path.join(current, part);
    const found = await fs.lstat(current).catch(() => undefined);
    if (found === undefined) break;
    if (found.isSymbolicLink()) return `${file} traverses a symlink`;
  }
  return "";
}

export const tried = <A>(what: string, attempt: () => Promise<A>): Effect.Effect<A, HostFailed> =>
  Effect.tryPromise({ try: attempt, catch: (cause) => failed(what, cause instanceof Error ? cause.message : String(cause)) });

export function filesIn(support: string) {
  const readBytes = (file: string, allowMissing: boolean): Effect.Effect<Buffer | undefined, HostFailed> => Effect.gen(function* () {
    const within = inside(support, file);
    if (typeof within !== "string") return yield* Effect.fail(within);
    const symlinked = yield* Effect.promise(() => noSymlinks(support, within));
    if (symlinked !== "") return yield* Effect.fail(failed(`read ${file}`, symlinked));
    const handle = yield* Effect.tryPromise({
      try: () => fs.open(within, constants.O_RDONLY | constants.O_NOFOLLOW),
      catch: (cause) => cause,
    }).pipe(Effect.catch((cause) => (allowMissing && cause instanceof Error && "code" in cause && cause.code === "ENOENT"
      ? Effect.succeed(undefined)
      : Effect.fail(failed(`read ${file}`, cause instanceof Error ? cause.message : String(cause))))));
    if (handle === undefined) return undefined;
    return yield* tried(`read ${file}`, async () => {
      try {
        const kept = await handle.stat();
        if (!kept.isFile()) throw new Error(`${file} is not a regular file`);
        if (kept.size > maxReadBytes) throw new Error(`${file} exceeds the ${maxReadBytes} byte limit`);
        const bytes = await handle.readFile();
        if (bytes.length > maxReadBytes) throw new Error(`${file} exceeds the ${maxReadBytes} byte limit`);
        return bytes;
      } finally {
        await handle.close();
      }
    });
  });

  const write = (file: string, text: string): Effect.Effect<void, HostFailed> => Effect.gen(function* () {
    const within = inside(support, file);
    if (typeof within !== "string") return yield* Effect.fail(within);
    if (within === support) return yield* Effect.fail(failed(`write ${file}`, "cannot overwrite the support directory"));
    const symlinked = yield* Effect.promise(() => noSymlinks(support, within));
    if (symlinked !== "") return yield* Effect.fail(failed(`write ${file}`, symlinked));
    yield* tried(`write ${file}`, async () => {
      await fs.mkdir(path.dirname(within), { recursive: true, mode: 0o700 });
      const draft = path.join(path.dirname(within), `.${path.basename(within)}.${process.pid}.${randomUUID()}.tmp`);
      const handle = await fs.open(draft, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try {
        await handle.writeFile(text);
        await handle.datasync();
      } finally {
        await handle.close();
      }
      try {
        await fs.rename(draft, within);
      } catch (error) {
        await fs.rm(draft, { force: true });
        throw error;
      }
    });
  });

  const remove = (file: string): Effect.Effect<void, HostFailed> => Effect.gen(function* () {
    const within = inside(support, file);
    if (typeof within !== "string") return yield* Effect.fail(within);
    if (within === support) return yield* Effect.fail(failed(`remove ${file}`, "the support directory itself is kept"));
    // Refuse removing through a symlinked component, which would delete
    // outside the data folder. Removing the link itself stays allowed:
    // only its parent path is checked, and rm unlinks the link, not its target.
    const symlinked = yield* Effect.promise(() => noSymlinks(support, path.dirname(within)));
    if (symlinked !== "") return yield* Effect.fail(failed(`remove ${file}`, symlinked));
    yield* tried(`remove ${file}`, () => fs.rm(within, { recursive: true, force: true }));
  });

  const list = (folder: string): Effect.Effect<readonly string[], HostFailed> => Effect.gen(function* () {
    const within = inside(support, folder);
    if (typeof within !== "string") return yield* Effect.fail(within);
    const symlinked = yield* Effect.promise(() => noSymlinks(support, within));
    if (symlinked !== "") return yield* Effect.fail(failed(`list ${folder}`, symlinked));
    return yield* tried(`list ${folder}`, async () => {
      const names = await fs.readdir(within).catch((error: unknown) => {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
        throw error;
      });
      return names.toSorted();
    });
  });
  return { readBytes, write, remove, list };
}
