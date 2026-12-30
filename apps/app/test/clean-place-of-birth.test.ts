// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts place-of-birth when cleaning a trace", () => {
  for (const line of ["value place_of_birth=hunter2secretvalue done", "value birthplace=hunter2secretvalue done", "value birth_place=hunter2secretvalue done", "value placeOfBirth=hunter2secretvalue done", JSON.stringify({ "place_of_birth": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value birth_weight=3kg done")).toBe("value birth_weight=3kg done");
});
