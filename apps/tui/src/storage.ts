import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const suffix = ".json";

export function folderStorage(folder: string): Storage {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const held = new Map<string, string>();
  for (const name of readdirSync(folder)) {
    if (!name.endsWith(suffix) || name.startsWith(".")) continue;
    try {
      held.set(decodeURIComponent(name.slice(0, -suffix.length)), readFileSync(path.join(folder, name), "utf8"));
    } catch {
      continue;
    }
  }
  const fileOf = (key: string) => path.join(folder, `${encodeURIComponent(key)}${suffix}`);
  const put = (key: string, value: string) => {
    const draft = path.join(folder, `.${process.pid}.${randomUUID()}.tmp`);
    writeFileSync(draft, value, { mode: 0o600, flag: "wx" });
    try {
      renameSync(draft, fileOf(key));
    } catch (error) {
      rmSync(draft, { force: true });
      throw error;
    }
  };
  return {
    get length() { return held.size; },
    clear: () => {
      for (const key of held.keys()) rmSync(fileOf(key), { force: true });
      held.clear();
    },
    getItem: (key) => held.get(key) ?? null,
    key: (index) => [...held.keys()][index] ?? null,
    removeItem: (key) => {
      held.delete(key);
      rmSync(fileOf(key), { force: true });
    },
    setItem: (key, value) => {
      if (held.get(key) === value) return;
      put(key, value);
      held.set(key, value);
    },
  };
}
