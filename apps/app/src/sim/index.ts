import { gitHubAccounts, simGitHub, type SimGitHub } from "./github.ts";
import type { Part } from "./part.ts";

export interface Sim {
  readonly github: SimGitHub;
  readonly parts: readonly Part[];
}

export function simulation(): Sim {
  const github = simGitHub();
  return { github, parts: [gitHubAccounts(github)] };
}
