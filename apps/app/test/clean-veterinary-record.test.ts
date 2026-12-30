// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts veterinary-record when cleaning a trace", () => {
  for (const line of ["value veterinary_record=hunter2secretvalue done", "value pet_medical_record=hunter2secretvalue done", "value pet_vaccination_record=hunter2secretvalue done", "value animal_microchip_record=hunter2secretvalue done", "value veterinaryRecord=hunter2secretvalue done", JSON.stringify({ "veterinary_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value vet_clinic_name=acme done")).toBe("value vet_clinic_name=acme done");
});
