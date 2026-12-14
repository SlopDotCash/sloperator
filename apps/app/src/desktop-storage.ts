// spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/accounts/index.md, "Story: Stay signed in"
import type { Directory } from "./world.ts";

const table = "state";
const directoryKey = "directory";
const partPrefix = "directory/";
const tracesKey = partPrefix + "traces";
const fundedKey = partPrefix + "funded";
const pullsKey = (id: string) => partPrefix + "pulls/" + id;

function unpack(records: Map<string, string>): string {
  const required = (key: string): unknown => {
    const raw = records.get(key);
    if (raw === undefined) throw new Error("Incomplete local directory");
    return JSON.parse(raw);
  };
  const rows = (key: string): unknown[] => {
    const value = required(key);
    if (!Array.isArray(value)) throw new Error("Unreadable local directory");
    return value;
  };
  const root = required(directoryKey);
  if (typeof root !== "object" || root === null || !("projects" in root) || !Array.isArray(root.projects)) throw new Error("Unreadable local directory");
  const projects = root.projects.map((project: unknown) => {
    if (typeof project !== "object" || project === null || !("id" in project) || typeof project.id !== "string") throw new Error("Unreadable project");
    return { ...project, pulls: rows(pullsKey(project.id)) };
  });
  return JSON.stringify({ ...root, projects, traces: rows(tracesKey), funded: rows(fundedKey) });
}

function open(legacy: Storage): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("sloperator", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(table);
      try {
        for (let index = 0; index < legacy.length; index += 1) {
          const key = legacy.key(index);
          if (key === null) continue;
          const value = legacy.getItem(key);
          if (value !== null) store.put(value, key);
        }
      } catch {
        store.transaction.abort();
      }
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open local storage"));
    request.onsuccess = () => resolve(request.result);
  });
}

function completed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Local storage transaction aborted"));
  });
}

async function read(database: IDBDatabase): Promise<Map<string, string>> {
  const transaction = database.transaction(table);
  const store = transaction.objectStore(table);
  const keys = store.getAllKeys();
  const values = store.getAll();
  await completed(transaction);
  const records = new Map<string, string>();
  keys.result.forEach((key, index) => {
    const value: unknown = values.result[index];
    if (typeof key !== "string" || typeof value !== "string") throw new Error("Unreadable local storage record");
    records.set(key, value);
  });
  return records;
}

export interface DesktopStorage extends Storage {
  saveDirectory(value: Directory): void;
  retry(): void;
  drain(): Promise<void>;
  close(this: void): void;
}

export async function desktopStorage(legacy: Storage, onFailure: () => void): Promise<DesktopStorage> {
  let database = await open(legacy);
  const held = await read(database);
  const parts = new Map<string, string>();
  for (const [key, value] of held) {
    if (key.startsWith(partPrefix)) {
      parts.set(key, value);
      held.delete(key);
    }
  }
  if (parts.size > 0) {
    const header = held.get(directoryKey);
    if (header === undefined) throw new Error("Missing local directory");
    parts.set(directoryKey, header);
    held.set(directoryKey, unpack(parts));
  }
  let latest: Directory | undefined;
  const pending = new Map<string, string | null>();
  let writing: Promise<void> | undefined;
  let warned = false;

  async function write(): Promise<void> {
    if (warned) {
      database.close();
      database = await open(legacy);
    }
    while (pending.size > 0) {
      const batch = new Map(pending);
      const transaction = database.transaction(table, "readwrite");
      const store = transaction.objectStore(table);
      try {
        for (const [key, value] of batch) {
          if (value === null) store.delete(key);
          else store.put(value, key);
        }
      } catch (error) {
        transaction.abort();
        throw error;
      }
      await completed(transaction);
      for (const [key, value] of batch) if (pending.get(key) === value) pending.delete(key);
      warned = false;
    }
  }

  function drain(): Promise<void> {
    if (!writing && pending.size > 0) {
      writing = Promise.resolve().then(write).finally(() => { writing = undefined; });
    }
    return writing ?? Promise.resolve();
  }

  function schedule(retry = false): void {
    if (writing || (warned && !retry)) return;
    void drain().catch(() => {
      if (warned) return;
      warned = true;
      onFailure();
    });
  }

  const encoded = new WeakMap<object, string>();
  function text(value: object): string {
    const cached = encoded.get(value);
    if (cached !== undefined) return cached;
    const result = JSON.stringify(value);
    encoded.set(value, result);
    return result;
  }

  function clearParts(): void {
    for (const key of parts.keys()) pending.set(key, null);
    parts.clear();
    latest = undefined;
  }

  function removeItem(key: string): void {
    if (!held.delete(key)) return;
    if (key === directoryKey) clearParts();
    pending.set(key, null);
    schedule();
  }

  return {
    get length() { return held.size; },
    key: (index) => [...held.keys()][index] ?? null,
    getItem: (key) => key === directoryKey && latest ? JSON.stringify(latest) : held.get(key) ?? null,
    clear: () => { for (const key of held.keys()) removeItem(key); },
    removeItem,
    setItem: (key, value) => {
      if (held.get(key) === value && key !== directoryKey) return;
      if (key === directoryKey) clearParts();
      held.set(key, value);
      pending.set(key, value);
      schedule();
    },
    saveDirectory: (value) => {
      const { traces, funded, projects, ...rest } = value;
      const next = new Map([[tracesKey, text(traces)], [fundedKey, text(funded)]]);
      const headers = projects.map(({ pulls, ...project }) => {
        next.set(pullsKey(project.id), text(pulls));
        return project;
      });
      next.set(directoryKey, JSON.stringify({ ...rest, projects: headers }));
      for (const key of parts.keys()) {
        if (next.has(key)) continue;
        parts.delete(key);
        pending.set(key, null);
      }
      for (const [key, raw] of next) {
        if (parts.get(key) === raw) continue;
        parts.set(key, raw);
        pending.set(key, raw);
      }
      latest = value;
      held.set(directoryKey, "");
      schedule();
    },
    drain,
    retry: () => { if (warned) schedule(true); },
    close: () => database.close(),
  };
}
