// spec/tui/index.md, "While the terminal asks something, the keys answer it and nothing else moves"; spec/tui/index.md, "What cannot be undone is done only from a confirmation the person answered yes"
import { Box, Text, useInput, usePaste } from "ink";
import { useState } from "react";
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

export function Field({ question, answered }: { question: Extract<Question, { kind: "Typing" }>; answered: () => void }) {
  const [text, setText] = useState(question.initial);
  const [at, setAt] = useState(question.initial.length);
  const put = (typed: string) => {
    const clean = question.multiline ? typed.replaceAll("\r\n", "\n").replaceAll("\r", "\n") : typed.replaceAll(/[\r\n]+/g, " ");
    setText(text.slice(0, at) + clean + text.slice(at));
    setAt(at + clean.length);
  };
  usePaste((pasted) => { put(pasted); });
  useInput((input, key) => {
    const name = keyName(input, key);
    if (name === "esc") return answered();
    if (name === "enter") {
      answered();
      question.done(text);
      return;
    }
    if (name === "ctrl-n" && question.multiline) return put("\n");
    if (name === "left") return setAt(Math.max(0, at - 1));
    if (name === "right") return setAt(Math.min(text.length, at + 1));
    if (name === "home" || name === "ctrl-a") return setAt(0);
    if (name === "end" || name === "ctrl-e") return setAt(text.length);
    if (name === "ctrl-u") {
      setText(text.slice(at));
      setAt(0);
      return;
    }
    if (name === "backspace") {
      if (at === 0) return;
      setText(text.slice(0, at - 1) + text.slice(at));
      setAt(at - 1);
      return;
    }
    if (name === "delete") {
      setText(text.slice(0, at) + text.slice(at + 1));
      return;
    }
    if (key.ctrl || key.meta || input === "") return;
    put(input);
  });
  const before = text.slice(0, at);
  const under = text.slice(at, at + 1);
  const after = text.slice(at + 1);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>{question.label}</Text>
      <Text>{before}<Text inverse>{under === "" || under === "\n" ? " " : under}</Text>{under === "\n" ? "\n" : ""}{after}</Text>
      <Text color="gray">{question.hint ?? (question.multiline ? "⏎ save · ctrl-n new line · esc cancel" : "⏎ save · esc cancel")}</Text>
    </Box>
  );
}

function Chooser({ question, answered, height }: { question: Extract<Question, { kind: "Choosing" }>; answered: () => void; height: number }) {
  const [filter, setFilter] = useState("");
  const [at, setAt] = useState(0);
  const query = filter.trim().toLowerCase();
  const shown = (question.options ?? []).filter((option) => query === "" || option.label.toLowerCase().includes(query));
  const index = Math.min(at, Math.max(0, shown.length - 1));
  useInput((input, key) => {
    const name = keyName(input, key);
    if (name === "esc") return answered();
    if (name === "up") return setAt(Math.max(0, index - 1));
    if (name === "down") return setAt(Math.min(shown.length - 1, index + 1));
    if (name === "pageup") return setAt(Math.max(0, index - 10));
    if (name === "pagedown") return setAt(Math.min(shown.length - 1, index + 10));
    if (name === "enter") {
      const picked = shown[index];
      if (!picked) return;
      answered();
      question.pick(picked.id);
      return;
    }
    if (!question.filter) return;
    if (name === "backspace") {
      setFilter(filter.slice(0, -1));
      setAt(0);
      return;
    }
    if (key.ctrl || key.meta || input === "" || name !== input) return;
    setFilter(filter + input.replaceAll(/[\r\n]+/g, ""));
    setAt(0);
  });
  usePaste((pasted) => {
    if (!question.filter) return;
    setFilter(filter + pasted.replaceAll(/[\r\n]+/g, ""));
    setAt(0);
  });
  const room = Math.max(3, height - 5);
  const first = Math.min(Math.max(0, index - Math.floor(room / 2)), Math.max(0, shown.length - room));
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>{question.title}</Text>
      {question.filter ? <Text color="gray">filter: <Text color="white">{filter}</Text><Text inverse> </Text></Text> : null}
      {question.failed ? <Text color="red" wrap="wrap">✗ {question.failed}</Text> : question.options === undefined ? <Text color="cyan">Reading…</Text> : shown.length === 0 ? <Text color="gray">{question.empty}</Text> : null}
      {shown.slice(first, first + room).map((option) => (
        <Text key={option.id} color={option === shown[index] ? "magenta" : undefined} wrap="truncate-end">
          {option === shown[index] ? "› " : "  "}{option.label}{option.detail ? <Text color="gray">  {option.detail}</Text> : null}
        </Text>
      ))}
      <Text color="gray">↑↓ move · ⏎ choose · esc cancel{question.filter ? " · type to filter" : ""}</Text>
    </Box>
  );
}

function Reader({ question, answered, height }: { question: Extract<Question, { kind: "Reading" }>; answered: () => void; height: number }) {
  const [top, setTop] = useState(0);
  const lines = question.text.split("\n").map((text, number) => ({ number, text }));
  const room = Math.max(3, height - 5);
  const last = Math.max(0, lines.length - room);
  useInput((input, key) => {
    const name = keyName(input, key);
    if (name === "esc" || name === "enter" || name === "q") return answered();
    if (name === "up" || name === "k") return setTop(Math.max(0, top - 1));
    if (name === "down" || name === "j") return setTop(Math.min(last, top + 1));
    if (name === "pageup") return setTop(Math.max(0, top - room));
    if (name === "pagedown" || name === " ") return setTop(Math.min(last, top + room));
    if (name === "home" || name === "g") return setTop(0);
    if (name === "end" || name === "G") return setTop(last);
  });
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>{question.title}</Text>
      {question.about ? <Text color="gray" wrap="truncate-end">{question.about}</Text> : null}
      {lines.slice(top, top + room).map((line) => <Text key={line.number} wrap="wrap">{line.text === "" ? " " : line.text}</Text>)}
      <Text color="gray">lines {Math.min(lines.length, top + 1)}–{Math.min(lines.length, top + room)} of {lines.length} · ↑↓ pgup pgdn scroll · esc close</Text>
    </Box>
  );
}

const keyHelp: readonly (readonly [string, string])[] = [
  ["1 2 3 4 5", "Accounts, Maintainer, Contributor, Traces, Diagnostics"],
  ["↑ ↓ / j k", "move between rows; pgup pgdn home end jump"],
  ["⏎", "open, or do the first action shown under the row"],
  ["letters", "the actions shown under the chosen row and at the bottom"],
  ["esc", "back to the list from a project; cancel a question"],
  ["tab", "pull requests or log, in a project"],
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

export function Asked({ question, answered, confirmed, height }: { question: Question; answered: () => void; confirmed: () => Promise<boolean>; height: number }) {
  switch (question.kind) {
    case "Confirming": return <Confirm question={question} answered={answered} confirmed={confirmed} />;
    case "Typing": return <Field question={question} answered={answered} />;
    case "Choosing": return <Chooser question={question} answered={answered} height={height} />;
    case "Reading": return <Reader question={question} answered={answered} height={height} />;
    case "Helping": return <Help answered={answered} />;
    default: {
      const _exhaustive: never = question;
      return _exhaustive;
    }
  }
}
