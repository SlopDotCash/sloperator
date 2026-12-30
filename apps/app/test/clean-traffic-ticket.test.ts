// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts traffic-ticket when cleaning a trace", () => {
  for (const line of ["value traffic_ticket_record=hunter2secretvalue done", "value speeding_ticket_record=hunter2secretvalue done", "value parking_ticket_record=hunter2secretvalue done", "value toll_violation_record=hunter2secretvalue done", "value trafficTicketRecord=hunter2secretvalue done", JSON.stringify({ "traffic_ticket_record": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value court_name=acme done")).toBe("value court_name=acme done");
});
