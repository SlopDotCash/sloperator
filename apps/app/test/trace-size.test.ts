import { expect, it } from "vitest";
import { traceSize } from "../src/ui/words.ts";

it("carries a rounded trace size into the next unit instead of printing 1024.0 kB", () => {
  expect(traceSize(1023)).toBe("1023 B");
  expect(traceSize(1536)).toBe("1.5 kB");
  expect(traceSize(1024 * 1024 - 1)).toBe("1.0 MB");
  expect(traceSize(1024 * 1024)).toBe("1.0 MB");
});
