// spec/app/traces/index.md, "A trace is cleaned of secrets on this Mac before any of it leaves"
import { expect, it } from "vitest";
import { cleanLine } from "../src/clean.ts";
import { exported, knownSecrets, serialized } from "../src/session.ts";

const root = "/Users/ada/repo";
const marker = "PRIVATE-NOTE-MARKER-7391";

function exportOf(command: string, others: readonly string[]): string {
  const session = {
    source: "client-file",
    detectedClient: "claude-code",
    steps: [
      { kind: "tool_call", cwd: root, tool: "Bash", args: { command }, call: { name: "Bash", input: { command } } },
      { kind: "tool_result", cwd: root, tool: "Bash", text: marker, call: { name: "Bash", input: { command } } },
    ],
  };
  const checkout = { root, tracked: ["README.md", "src/a.ts"], others, ignored: [], licence: "MIT" };
  const known = knownSecrets([], [], false, []);
  return serialized(exported(session as never, checkout as never, { homeDir: "/Users/ada", userName: "ada", env: {} }, known,
    { client: "sloperator", clientVersion: "0", provider: "Claude", model: "m", repository: "ada/repo", startCommit: null, endCommit: null }, cleanLine));
}

it("redacts a result whose command names an outside file past the token cap or a spaced relative file in quotes", () => {
  const fillers = Array(399).fill("README.md").join(" ");
  expect(exportOf(`cat ${fillers} /Users/ada/private.txt`, [])).not.toContain(marker);
  expect(exportOf(`cat "my notes.txt"`, ["my notes.txt"])).not.toContain(marker);
  expect(exportOf(`cat 'my notes.txt'`, ["my notes.txt"])).not.toContain(marker);
  expect(exportOf(`cat "notes/my file.txt"`, ["notes/my file.txt"])).not.toContain(marker);
  expect(exportOf(`cat ${Array(398).fill("README.md").join(" ")} /Users/ada/private.txt`, [])).not.toContain(marker);
  expect(exportOf(`cat "/Users/ada/My Docs/private.txt"`, [])).not.toContain(marker);
  expect(exportOf("cat README.md", [])).toContain(marker);
  expect(exportOf(`git commit -m "fix bug"`, [])).toContain(marker);
});
