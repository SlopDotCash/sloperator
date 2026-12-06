import { boat, simBoat, type SimBoat } from "./boat.ts";
import { contributorAgent, fundedGitHub, simFunded, type SimFunded } from "./funded.ts";
import { gitHubAccounts, simGitHub, type SimGitHub } from "./github.ts";
import type { Part } from "./part.ts";
import { git, gitHubRepos, maintainerAgent, simRepos, type SimRepos } from "./repos.ts";
import { simSlop, slopCash, type SimSlop } from "./slop.ts";
import { simVendors, vendorClis, type SimVendors } from "./vendors.ts";

export type Script = (prompt: string, cwd: string, at: number) => string | undefined;

export interface Sim {
  readonly github: SimGitHub;
  readonly repos: SimRepos;
  readonly funded: SimFunded;
  readonly boat: SimBoat;
  readonly slop: SimSlop;
  readonly vendors: SimVendors;
  readonly scripts: Script[];
  readonly parts: Part[];
}

export function simulation(): Sim {
  const github = simGitHub();
  const slop = simSlop();
  const vendors = simVendors();
  const repos = simRepos();
  const boxes = simBoat();
  const funded = simFunded(repos);
  const scripts: Script[] = [maintainerAgent(repos), contributorAgent(repos, funded)];
  const sim: Sim = { github, repos, funded, boat: boxes, slop, vendors, scripts, parts: [gitHubAccounts(github), vendorClis(vendors, scripts), slopCash(slop), fundedGitHub(github, repos, funded), gitHubRepos(github, repos), git(github, repos), boat(boxes)] };
  return sim;
}
