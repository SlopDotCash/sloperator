export interface Notice {
  readonly title: string;
  readonly body: string;
}

export interface Pinned {
  readonly attention: readonly string[];
  readonly notice: Notice | undefined;
  readonly opened: string;
  readonly keeper: string;
  readonly keeperWarning: string;
}

export interface Board {
  subscribe(this: void, heard: () => void): () => void;
  get(this: void): Pinned;
  attend(this: void, lines: readonly string[]): void;
  notify(this: void, notice: Notice): void;
  opened(this: void, url: string): void;
  kept(this: void, status: string, warning: string): void;
  dismiss(this: void): void;
}

export function board(): Board {
  let now: Pinned = { attention: [], notice: undefined, opened: "", keeper: "", keeperWarning: "" };
  const hearers = new Set<() => void>();
  const change = (next: Partial<Pinned>) => {
    now = { ...now, ...next };
    for (const heard of hearers) heard();
  };
  return {
    subscribe: (heard) => {
      hearers.add(heard);
      return () => { hearers.delete(heard); };
    },
    get: () => now,
    attend: (lines) => { change({ attention: lines }); },
    notify: (notice) => { change({ notice }); },
    opened: (url) => { change({ opened: url }); },
    kept: (status, warning) => { change({ keeper: status, keeperWarning: warning }); },
    dismiss: () => { change({ notice: undefined, opened: "" }); },
  };
}
