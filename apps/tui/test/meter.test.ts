import { expect, it } from "vitest";
import { meter } from "../src/ui/rows.ts";

it("shows an unknown meter for NaN and rounds a fractional percent", () => {
  expect(meter(Number.NaN)).toBe("··········   –");
  expect(meter(33.333)).toBe("███░░░░░░░  33%");
  expect(meter(-1)).toBe("··········   –");
});
