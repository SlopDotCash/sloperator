// spec/tui/index.md, "While the terminal asks something, the keys answer it and nothing else moves"; spec/tui/index.md, "What cannot be undone is done only from a confirmation the person answered yes"
import { Box, Text, useInput, usePaste } from "ink";
import { stop, useKeys } from "./keys.ts";
import { useRef, useState } from "react";
import type { Question } from "./asking.ts";
import { keyName } from "./rows.ts";

function Confirm({ question, answered, confirmed }: { question: Extract<Question, { kind: "Confirming" }>; answered: () => void; confirmed: () => Promise<boolean> }) {
  useInput((input) => {
    if (input === "y" || input === "Y") {
      void confirmed().then((accepted) => { if (accepted) question.run(); });
      return;
    }
    answered();
  });
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="red" paddingX={1}>
      <Text bold>{question.text}</Text>
      {question.detail ? <Text>{question.detail}</Text> : null}
      <Text color="red">y {question.yes} · any other key keeps it</Text>
    </Box>
  );
}

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : undefined;

/** Grapheme-cluster boundaries of `text`, so editing never splits an emoji, ZWJ sequence or combining mark. */
function graphemeBoundaries(text: string): number[] {
  if (!segmenter) return [...text].reduce<number[]>((bounds, char) => [...bounds, bounds.at(-1)! + char.length], [0]);
  return [...segmenter.segment(text)].map((part) => part.index).concat(text.length);
}

const previousGrapheme = (text: string, at: number): number => graphemeBoundaries(text).filter((bound) => bound < at).at(-1) ?? 0;
const nextGrapheme = (text: string, at: number): number => graphemeBoundaries(text).find((bound) => bound > at) ?? text.length;

export function Field({ question, answered }: { question: Extract<Question, { kind: "Typing" }>; answered: () => void }) {
  const [draft, setDraft] = useState({ text: question.initial, at: question.initial.length });
  const liveRef = useRef(draft);
  const change = (next: { readonly text: string; readonly at: number }) => {
    liveRef.current = next;
    setDraft(next);
  };
  const put = (typed: string) => {
    const { text, at } = liveRef.current;
    const clean = question.multiline ? typed.replaceAll("\r\n", "\n").replaceAll("\r", "\n") : typed.replaceAll(/[\r\n]+/g, " ");
    change({ text: text.slice(0, at) + clean + text.slice(at), at: at + clean.length });
  };
  usePaste((pasted) => { put(pasted); });
  useKeys((input, key) => {
    const name = keyName(input, key);
    const { text, at } = liveRef.current;
    if (name === "esc") {
      answered();
      return stop;
    }
    if (name === "enter") {
      answered();
      question.done(text);
      return stop;
    }
    if (name === "ctrl-n" && question.multiline) return put("\n");
    if (name === "left") return change({ text, at: previousGrapheme(text, at) });
    if (name === "right") return change({ text, at: nextGrapheme(text, at) });
    if (name === "home" || name === "ctrl-a") return change({ text, at: 0 });
    if (name === "end" || name === "ctrl-e") return change({ text, at: text.length });
    if (name === "ctrl-u") return change({ text: text.slice(at), at: 0 });
    if (name === "backspace") { const before = previousGrapheme(text, at); return at === 0 ? undefined : change({ text: text.slice(0, before) + text.slice(at), at: before }); }
    if (name === "delete") return change({ text: text.slice(0, at) + text.slice(nextGrapheme(text, at)), at });
    if (key.ctrl || key.meta || input === "") return undefined;
    put(input);
    return undefined;
  });
  const { text, at } = draft;
  const before = text.slice(0, at);
  const under = text.slice(at, nextGrapheme(text, at));
  const after = text.slice(at + under.length);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>{question.label}</Text>
      <Text>{before}<Text inverse>{under === "" || under === "\n" ? " " : under}</Text>{under === "\n" ? "\n" : ""}{after}</Text>
      <Text color="gray">{question.hint ?? (question.multiline ? "⏎ save · ctrl-n new line · esc cancel" : "⏎ save · esc cancel")}</Text>
    </Box>
  );
}

function Chooser({ question, answered, height }: { question: Extract<Question, { kind: "Choosing" }>; answered: () => void; height: number }) {
  const [view, setView] = useState({ filter: "", at: 0 });
  const liveRef = useRef(view);
  const change = (next: { readonly filter: string; readonly at: number }) => {
    liveRef.current = next;
    setView(next);
  };
  const shownFor = (filter: string) => {
    const query = filter.trim().toLowerCase();
    return (question.options ?? []).filter((option) => query === "" || option.label.toLowerCase().includes(query));
  };
  const shown = shownFor(view.filter);
  const index = Math.min(view.at, Math.max(0, shown.length - 1));
  useKeys((input, key) => {
    const name = keyName(input, key);
    const { filter, at } = liveRef.current;
    const now = shownFor(filter);
    const here = Math.min(at, Math.max(0, now.length - 1));
    if (name === "esc") {
      answered();
      return stop;
    }
    if (name === "up") return change({ filter, at: Math.max(0, here - 1) });
    if (name === "down") return change({ filter, at: Math.min(Math.max(0, now.length - 1), here + 1) });
    if (name === "pageup") return change({ filter, at: Math.max(0, here - 10) });
    if (name === "pagedown") return change({ filter, at: Math.min(Math.max(0, now.length - 1), here + 10) });
    if (name === "enter") {
      const picked = now[here];
      if (!picked) return undefined;
      answered();
      question.pick(picked.id);
      return stop;
    }
    if (!question.filter) return undefined;
    if (name === "backspace") return change({ filter: filter.slice(0, previousGrapheme(filter, filter.length)), at: 0 });
    if (key.ctrl || key.meta || input === "" || name !== input) return undefined;
    change({ filter: filter + input, at: 0 });
    return undefined;
  });
  usePaste((pasted) => {
    if (!question.filter) return;
    change({ filter: liveRef.current.filter + pasted.replaceAll(/[\r\n]+/g, ""), at: 0 });
  });
  const filter = view.filter;
  const room = Math.max(3, height - 5);
  const first = Math.min(Math.max(0, index - Math.floor(room / 2)), Math.max(0, shown.length - room));
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>{question.title}</Text>
      {question.filter ? <Text color="gray">filter: <Text color="white">{filter}</Text><Text inverse> </Text></Text> : null}
      {question.failed ? <Text color="red" wrap="wrap">✗ {question.failed}</Text> : question.options === undefined ? <Text color="cyan">Reading…</Text> : shown.length === 0 ? <Text color="gray">{(question.options ?? []).length > 0 && filter.trim() !== "" ? `Nothing matches “${filter.trim()}”` : question.empty}</Text> : null}
      {shown.slice(first, first + room).map((option) => (
        <Text key={option.id} color={option === shown[index] ? "magenta" : undefined} wrap="truncate-end">
          {option === shown[index] ? "› " : "  "}{option.label}{option.detail ? <Text color="gray">  {option.detail}</Text> : null}
        </Text>
      ))}
      <Text color="gray">↑↓ move · ⏎ choose · esc cancel{question.filter ? " · type to filter" : ""}</Text>
    </Box>
  );
}

function Reader({ question, answered, height, width }: { question: Extract<Question, { kind: "Reading" }>; answered: () => void; height: number; width: number }) {
  const room = Math.max(3, height - 5 - (question.about ? 1 : 0));
  const across = Math.max(20, width - 4);
  const lines = question.text.split("\n").flatMap((line, number) => {
    const pieces = line === "" ? [""] : Array.from({ length: Math.ceil(line.length / across) }, (_, index) => line.slice(index * across, (index + 1) * across));
    return pieces.map((text, piece) => ({ key: `${number}:${piece}`, text, number }));
  });
  const last = Math.max(0, lines.length - room);
  const [top, setTop] = useState(0);
  const liveRef = useRef(0);
  const scroll = (next: number) => {
    liveRef.current = Math.min(last, Math.max(0, next));
    setTop(liveRef.current);
  };
  useKeys((input, key) => {
    const name = keyName(input, key);
    if (name === "esc" || name === "enter" || name === "q") {
      answered();
      return stop;
    }
    if (name === "up" || name === "k") return scroll(liveRef.current - 1);
    if (name === "down" || name === "j") return scroll(liveRef.current + 1);
    if (name === "pageup") return scroll(liveRef.current - room);
    if (name === "pagedown" || name === " ") return scroll(liveRef.current + room);
    if (name === "home" || name === "g") return scroll(0);
    if (name === "end" || name === "G") return scroll(last);
    return undefined;
  });
  const shown = lines.slice(top, top + room);
  const total = question.text.split("\n").length;
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold wrap="truncate-end">{question.title}</Text>
      {question.about ? <Text color="gray" wrap="truncate-end">{question.about}</Text> : null}
      {shown.map((line) => <Text key={line.key} wrap="truncate-end">{line.text === "" ? " " : line.text}</Text>)}
      <Text color="gray" wrap="truncate-end">lines {(shown[0]?.number ?? 0) + 1}–{(shown.at(-1)?.number ?? 0) + 1} of {total} · ↑↓ pgup pgdn scroll · esc close</Text>
    </Box>
  );
}

const keyHelp: readonly (readonly [string, string])[] = [
  ["1 2 3 4 5", "Accounts, Maintainer, Contributor, Traces, Diagnostics"],
  ["↑ ↓ / j k", "move between rows; pgup pgdn home end jump"],
  ["⏎", "open or expand the chosen row; it never changes anything"],
  ["space", "switch the chosen setting on or off"],
  ["letters", "the actions shown under the chosen row and at the bottom"],
  ["esc", "back to the list from a project; cancel a question"],
  ["tab", "next tab of a project: in progress, merged, closed, issues, log; shift-tab goes back"],
  ["?", "these keys"],
  ["q", "quit, after asking; ctrl-c quits at once"],
];

function Help({ answered }: { answered: () => void }) {
  useInput(() => { answered(); });
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>Keys</Text>
      {keyHelp.map(([keys, what]) => <Text key={keys}><Text color="magenta">{keys.padEnd(12)}</Text>{what}</Text>)}
      <Text color="gray">The loops keep working while this terminal is open. Any key closes this.</Text>
    </Box>
  );
}

export function Asked({ question, answered, confirmed, height, width }: { question: Question; answered: () => void; confirmed: () => Promise<boolean>; height: number; width: number }) {
  switch (question.kind) {
    case "Confirming": return <Confirm question={question} answered={answered} confirmed={confirmed} />;
    case "Typing": return <Field question={question} answered={answered} />;
    case "Choosing": return <Chooser question={question} answered={answered} height={height} />;
    case "Reading": return <Reader question={question} answered={answered} height={height} width={width} />;
    case "Helping": return <Help answered={answered} />;
    default: {
      const _exhaustive: never = question;
      return _exhaustive;
    }
  }
}
