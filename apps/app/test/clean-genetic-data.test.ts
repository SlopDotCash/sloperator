// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts genetic-data when cleaning a trace", () => {
  for (const line of ["value genetic_test_result=hunter2secretvalue done", "value dna_sequence=hunter2secretvalue done", "value genetic_marker=hunter2secretvalue done", "value genome_data=hunter2secretvalue done", "value geneticTestResult=hunter2secretvalue done", JSON.stringify({ "genetic_test_result": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value genetic_counselor=ada done")).toBe("value genetic_counselor=ada done");
});
