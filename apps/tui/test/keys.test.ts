import type { Key } from "ink";
import { expect, test } from "vitest";
import { eachKey } from "../src/ui/keys.ts";

const key = {
  upArrow: false, downArrow: false, leftArrow: false, rightArrow: false,
  pageDown: false, pageUp: false, home: false, end: false,
  return: false, escape: false, ctrl: false, shift: false, tab: false,
  backspace: false, delete: false, meta: false,
} as Key;

const shape = (input: string) => eachKey(input, key).map(([one, oneKey]) => [one, oneKey.return === true]);

test("a pasted CRLF is one Enter, not two", () => {
  expect(shape("a\r\nb")).toEqual([["a", false], ["", true], ["b", false]]);
  expect(shape("a\r\n")).toEqual([["a", false], ["", true]]);
});

test("separate CR and LF presses still count separately", () => {
  expect(shape("a\rb")).toEqual([["a", false], ["", true], ["b", false]]);
  expect(shape("a\nb")).toEqual([["a", false], ["", true], ["b", false]]);
  expect(shape("a\r\rb")).toEqual([["a", false], ["", true], ["", true], ["b", false]]);
});
