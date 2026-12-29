// spec/tui/index.md, "Story: Run Sloperator in a terminal"
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { folderStorage } from "../src/storage.ts";

it("keeps dot-prefixed and empty keys across a restart", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "sloperator-storage-"));
  try {
    const first = folderStorage(folder);
    first.setItem(".draft", "dot");
    first.setItem("", "empty");
    first.setItem("normal", "yes");
    const reopened = folderStorage(folder);
    expect(reopened.getItem(".draft")).toBe("dot");
    expect(reopened.getItem("")).toBe("empty");
    expect(reopened.getItem("normal")).toBe("yes");
    expect(reopened.length).toBe(3);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
