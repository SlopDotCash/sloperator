// spec/app/maintainer/index.md, "Story: See that it is running"; spec/app/accounts/index.md, "Story: Stay signed in"
import { expect, it } from "vitest";
import { desktopStorage } from "../src/desktop-storage.ts";
import { appended, worldOver } from "../src/world.ts";

it("migrates the old profile once, saves beyond the web storage quota, and reopens the latest directory, machines and logs together", async () => {
  await new Promise<void>((resolve, reject) => {
    const reset = indexedDB.deleteDatabase("sloperator");
    reset.onsuccess = () => resolve();
    reset.onerror = () => reject(reset.error ?? new Error("Could not reset the test database"));
  });
  const legacy = JSON.stringify({
    github: [{ handle: "ada", name: "Ada", via: "Cli" }],
    projects: [{ id: "ada/engine", pulls: [{ number: 1, title: "First", body: "original" }] }],
    traces: [{ id: "before", project: "ada/engine", path: "before.txt" }],
    funded: [{ id: "funded", repo: "ada/engine" }],
  });
  localStorage.setItem("directory", legacy);
  localStorage.setItem("trace/before", "saved");
  localStorage.setItem("log/app", JSON.stringify([{ at: 1, text: "before", tone: "Plain" }]));
  const failures: string[] = [];
  const open = () => desktopStorage(localStorage, () => { failures.push("save"); });
  const storage = await open();
  const first = worldOver(storage);
  const project = first.directory.get().projects[0];
  expect(project.pulls[0].body).toBe("original");
  expect(storage.getItem("trace/before")).toBe("saved");
  const body = "a".repeat(65536);
  const pulls = Array.from({ length: 100 }, (_, index) => ({ ...project.pulls[0], number: index + 1, body }));
  first.directory.edit((directory) => ({ ...directory, projects: [{ ...project, pulls }, { ...project, id: "old/repo" }] }));
  await storage.drain();
  storage.setItem("trace/after", "pending");
  const saving = storage.drain();
  await Promise.resolve();
  first.directory.edit((directory) => appended({ ...directory, projects: [{ ...project, pulls, doing: "Working" }] }, "app", { at: 2, text: "after", tone: "Good" }));
  storage.setItem("trace/after", "done");
  storage.removeItem("trace/before");
  first.directory.flush();
  await saving;
  await storage.drain();
  storage.close();
  const again = await open();
  const restored = worldOver(again).directory.get();
  expect(restored.github[0].handle).toBe("ada");
  expect(restored.projects).toHaveLength(1);
  expect(restored.projects[0].doing).toBe("Working");
  expect(restored.projects[0].pulls).toHaveLength(100);
  expect(restored.projects[0].pulls.at(-1)?.body).toBe(body);
  expect(restored.traces[0].path).toBe("before.txt");
  expect(restored.funded[0].repo).toBe("ada/engine");
  expect(restored.logs.app.map((line) => line.text)).toEqual(["before", "after"]);
  expect(again.getItem("trace/after")).toBe("done");
  expect(again.getItem("trace/before")).toBeNull();
  expect(localStorage.getItem("directory")).toBe(legacy);
  expect(failures).toEqual([]);
  again.close();
  again.setItem("trace/after", "retry");
  await expect(again.drain()).rejects.toThrow();
  again.setItem("trace/after", "latest");
  again.retry();
  await again.drain();
  again.close();
  const recovered = await open();
  expect(recovered.getItem("trace/after")).toBe("latest");
  expect(failures).toEqual(["save"]);
  recovered.close();
});
