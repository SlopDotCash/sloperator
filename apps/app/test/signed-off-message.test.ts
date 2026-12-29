import { expect, it } from "vitest";
import { signedOffMessage } from "../src/repo.vibe";

const trailer = "Signed-off-by: ada <ada@users.noreply.github.com>";

it("separates the sign-off trailer from a conventional-commit subject", () => {
  expect(signedOffMessage("fix: handle null\n", trailer)).toBe(`fix: handle null\n\n${trailer}\n`);
  expect(signedOffMessage("Fix the thing\n\nCo-Authored-By: Grace <grace@example.com>\n", trailer)).toBe(
    `Fix the thing\n\nCo-Authored-By: Grace <grace@example.com>\n${trailer}\n`,
  );
});
