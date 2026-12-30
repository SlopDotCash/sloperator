// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts photo-library when cleaning a trace", () => {
  for (const line of ["value photo_library_record=hunter2secretvalue done", "value private_photo_album=hunter2secretvalue done", "value photo_metadata_record=hunter2secretvalue done", "value deleted_photo_record=hunter2secretvalue done", "value photoLibraryRecord=hunter2secretvalue done", JSON.stringify({ "photo_library_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value album_name=acme done")).toBe("value album_name=acme done");
});
