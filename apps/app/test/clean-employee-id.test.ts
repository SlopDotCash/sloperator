// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { clean, leaks } from "../src/clean.ts";

it("redacts employee-id when cleaning a trace", () => {
  for (const line of ["value employee_id=hunter2secretvalue done", "value employee_number=hunter2secretvalue done", "value staff_id=hunter2secretvalue done", "value worker_id=hunter2secretvalue done", "value employeeId=hunter2secretvalue done", JSON.stringify({ "employee_id": "hunter2secretvalue" })]) {
    const cleaned = clean(line);
    expect(cleaned).not.toContain("hunter2secretvalue");
    expect(cleaned).toContain("[REDACTED:CREDENTIAL]");
    expect(leaks(line)).toContain("secret");
    expect(leaks(cleaned)).toEqual([]);
  }
  expect(clean("value employee_department=eng done")).toBe("value employee_department=eng done");
});
