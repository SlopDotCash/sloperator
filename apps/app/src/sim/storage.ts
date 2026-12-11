export function memoryStorage(maxKeys = Infinity): Storage {
  const held = new Map<string, string>();
  return {
    get length() { return held.size; },
    clear: () => { held.clear(); },
    getItem: (key) => held.get(key) ?? null,
    key: (index) => [...held.keys()][index] ?? null,
    removeItem: (key) => { held.delete(key); },
    setItem: (key, value) => {
      if (!held.has(key) && held.size >= maxKeys) throw new Error("Storage is full");
      held.set(key, value);
    },
  };
}
