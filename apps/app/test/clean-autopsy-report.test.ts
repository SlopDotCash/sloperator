// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts autopsy-report when cleaning a trace", () => {
  for (const line of ["value autopsy_report_record=hunter2secretvalue done", "value coroner_report_record=hunter2secretvalue done", "value cremation_record=hunter2secretvalue done", "value cemetery_plot_record=hunter2secretvalue done", "value autopsyReportRecord=hunter2secretvalue done", JSON.stringify({ "autopsy_report_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value office_name=acme done")).toBe("value office_name=acme done");
});
