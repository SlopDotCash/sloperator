// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts service-animal when cleaning a trace", () => {
  for (const line of ["value service_animal_record=hunter2secretvalue done", "value emotional_support_animal_record=hunter2secretvalue done", "value guide_dog_record=hunter2secretvalue done", "value therapy_animal_record=hunter2secretvalue done", "value serviceAnimalRecord=hunter2secretvalue done", JSON.stringify({ "service_animal_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value clinic_name=acme done")).toBe("value clinic_name=acme done");
});
