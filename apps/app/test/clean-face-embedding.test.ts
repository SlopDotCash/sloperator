// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts face-embedding when cleaning a trace", () => {
  for (const line of ["value face_embedding=hunter2secretvalue done", "value facial_embedding=hunter2secretvalue done", "value voiceprint=hunter2secretvalue done", "value voice_embedding=hunter2secretvalue done", "value faceEmbedding=hunter2secretvalue done", JSON.stringify({ "face_embedding": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value embedding_model=acme done")).toBe("value embedding_model=acme done");
});
