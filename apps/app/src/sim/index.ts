import { boat, simBoat, type SimBoat } from "./boat.ts";
import { contributorAgent, fundedGitHub, simFunded, type SimFunded } from "./funded.ts";
import { gitHubAccounts, simGitHub, type SimGitHub } from "./github.ts";
import { type Files, filesOver, type Part, type SimUser } from "./part.ts";
import { git, gitHubRepos, maintainerAgent, simRepos, type SimRepos } from "./repos.ts";
import { simSlop, slopCash, type SimSlop } from "./slop.ts";
import { simVendors, vendorClis, type SimVendors } from "./vendors.ts";

export type Script = (prompt: string, cwd: string, at: number) => string | undefined;

export interface SimHost {
  readonly files: Files;
  readonly user: SimUser;
  readonly secrets: Map<string, string>;
  readonly missing: Set<string>;
  readonly installFails: Set<string>;
  readonly stuck: Set<string>;
  readonly notified: { title: string; body: string }[];
  readonly stopped: string[];
  readonly opened: string[];
  attention: readonly string[];
  offline: boolean;
}

export interface Sim {
  readonly host: SimHost;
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
  const files = filesOver(new Map());
  const github = simGitHub();
  const slop = simSlop();
  const user: SimUser = {
    env: { HOME: "/home/ada", XDG_CONFIG_HOME: "/home/ada/.config" },
    files: new Set(["/home/ada/.config/git/config", "/home/ada/.config/gh/hosts.yml", "/home/ada/.config/mise/config.toml", "/home/ada/.local/share/mise/shims/node"]),
    platform: "linux",
    keyring: false,
  };
  const vendors = simVendors(files, user);
  const repos = simRepos();
  const boxes = simBoat();
  const funded = simFunded(repos);
  const scripts: Script[] = [maintainerAgent(repos), contributorAgent(repos, funded)];
  const host: SimHost = { files, user, secrets: new Map(), missing: new Set(), installFails: new Set(), stuck: new Set(), notified: [], stopped: [], opened: [], attention: [], offline: false };
  const sim: Sim = { host, github, repos, funded, boat: boxes, slop, vendors, scripts, parts: [gitHubAccounts(github), vendorClis(vendors, scripts), slopCash(slop), fundedGitHub(github, repos, funded), gitHubRepos(github, repos), git(github, repos), boat(boxes)] };
  return sim;
}
